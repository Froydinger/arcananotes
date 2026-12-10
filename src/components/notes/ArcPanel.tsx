import { useState, useRef, useEffect, useCallback, CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { X, ArrowRight, Plus, Trash2, MessageSquare, ChevronLeft } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import { toast } from '@/components/ui/sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { sanitizeForDisplay, sanitizePrivateNoteContent } from '@/lib/sanitization';
import { NOTE_TEMPLATES, getNoteTemplate } from '@/lib/noteTemplates';
import arcAiLogo from '@/assets/arc-ai-logo.png.asset.json';
import arcMascotPencil from '@/assets/arc-mascot-pencil.png.asset.json';
import { parseArcEdits, applySurgicalEdit, applySurgicalEdits, type ArcEdit } from '@/lib/surgicalEdit';

interface ArcPanelProps {
  noteId?: string;
  noteContent?: string;
  noteTitle?: string;
  notePlainText?: string;
  ephemeral?: boolean;
  onContentReplace?: (content: string) => void;
  onTitleReplace?: (title: string) => void;
  onCreateNote?: (content: string, title: string) => void;
  onCreateChecklist?: (title: string, items: { content: string; completed: boolean }[]) => void;
}

type Message = { role: 'user' | 'assistant'; content: string };

type Conversation = {
  id: string;
  title: string;
  messages: Message[];
  created_at: string;
  updated_at: string;
};

const QUICK_PROMPTS = [
  { label: 'Suggest a Note', prompt: '' as string, dynamic: true },
  { label: 'Improve Writing', prompt: 'Improve this note to be more engaging and well-structured. Keep the original voice.', requiresContent: true },
  { label: 'Make it Shorter', prompt: 'Make this note more concise while keeping its core message.', requiresContent: true },
  { label: 'Fix Grammar', prompt: 'Fix any grammar, spelling, or punctuation errors in this text. Return surgical edits only.', requiresContent: true },
  { label: 'Line Edits', prompt: 'Go through this note line by line and propose surgical edits for the weakest sentences. Keep my voice. Return them as targeted edits, not a rewrite.', requiresContent: true },
];

const CHAT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-assist`;

/** Readable plain text from note HTML, with block breaks preserved so Arc can quote lines exactly. */
const htmlToPlainText = (html: string): string => {
  const div = document.createElement('div');
  div.innerHTML = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, '\n');
  return (div.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
};

export function ArcPanel({ noteId, noteContent = '', noteTitle = '', notePlainText, ephemeral = false, onContentReplace, onTitleReplace, onCreateNote, onCreateChecklist }: ArcPanelProps) {
  const { user } = useAuth();
  const location = useLocation();
  const isNotePage = location.pathname.startsWith('/note/');
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvoId, setActiveConvoId] = useState<string | null>(null);
  const [vpStyle, setVpStyle] = useState<CSSProperties>({});
  const [appliedEdits, setAppliedEdits] = useState<Set<string>>(new Set());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const hasContext = !!(notePlainText ?? noteContent).trim();
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.style.height = 'auto';
      inputRef.current.style.height = Math.min(inputRef.current.scrollHeight, 80) + 'px';
    }
  }, [input]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [isOpen]);

  // Keep overlay anchored when mobile keyboard opens
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined' || !window.visualViewport) return;
    const update = () => {
      const vp = window.visualViewport!;
      setVpStyle({ top: vp.offsetTop, height: vp.height });
    };
    update();
    window.visualViewport.addEventListener('resize', update);
    window.visualViewport.addEventListener('scroll', update);
    return () => {
      window.visualViewport!.removeEventListener('resize', update);
      window.visualViewport!.removeEventListener('scroll', update);
      setVpStyle({});
    };
  }, [isOpen]);

  // Reset chat when switching notes
  useEffect(() => {
    setMessages([]);
    setActiveConvoId(null);
    setShowHistory(false);
    if (isOpen && user) loadConversations();
  }, [noteId]);

  useEffect(() => {
    if (isOpen && user) loadConversations();
  }, [isOpen, user]);

  const loadConversations = async () => {
    if (ephemeral || !user) return;
    let query = supabase
      .from('arc_conversations')
      .select('*')
      .order('updated_at', { ascending: false });

    if (noteId) {
      query = query.eq('note_id', noteId);
    } else {
      query = query.is('note_id', null);
    }

    const { data } = await query;
    if (data) {
      setConversations(data.map(c => ({
        ...c,
        messages: (c.messages as any) as Message[],
      })));
    }
  };

  const saveConversation = useCallback(async (msgs: Message[], convoId: string | null) => {
    if (ephemeral || !user || msgs.length === 0) return;
    const firstUserMsg = msgs.find(m => m.role === 'user');
    const title = firstUserMsg
      ? firstUserMsg.content.substring(0, 60) + (firstUserMsg.content.length > 60 ? '...' : '')
      : 'New chat';

    if (convoId) {
      await supabase
        .from('arc_conversations')
        .update({ messages: msgs as any, title, updated_at: new Date().toISOString() })
        .eq('id', convoId);
    } else {
      const { data } = await supabase
        .from('arc_conversations')
        .insert({ user_id: user.id, messages: msgs as any, title, note_id: noteId || null })
        .select('id')
        .single();
      if (data) {
        setActiveConvoId(data.id);
        return data.id;
      }
    }
    return convoId;
  }, [ephemeral, user, noteId]);

  const handleNewChat = () => {
    request.current?.abort();
    request.current = null;
    setShowTemplates(false);
    setMessages([]);
    setInput('');
    setIsLoading(false);
    setActiveConvoId(null);
    setShowHistory(false);
  };

  const handleLoadConvo = (convo: Conversation) => {
    setMessages(convo.messages);
    setActiveConvoId(convo.id);
    setShowHistory(false);
  };

  const handleDeleteConvo = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await supabase.from('arc_conversations').delete().eq('id', id);
    setConversations(prev => prev.filter(c => c.id !== id));
    if (activeConvoId === id) handleNewChat();
    toast.success('Chat deleted');
  };

  const streamChat = async (userMessage: string, includeContext = true) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const userMsg: Message = { role: 'user', content: userMessage };

    let contextMessage = userMessage;
    if (includeContext && hasContext) {
      contextMessage = `${userMessage}\n\nCurrent note title: "${noteTitle}"\nCurrent note content (copy text exactly when proposing edits):\n"""\n${notePlainText ?? htmlToPlainText(noteContent)}\n"""`;
    }

    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setIsLoading(true);

    let assistantContent = '';

    try {
      // Get the user's session token for authenticated requests
      const { data: { session } } = await supabase.auth.getSession();
      if (controller.signal.aborted) return;
      if (!session?.access_token) {
        toast.error('Please sign in to use Arc AI.');
        setIsLoading(false);
        return;
      }

      const apiMessages = newMessages.map((m, i) =>
        i === newMessages.length - 1 && m.role === 'user'
          ? { role: 'user' as const, content: contextMessage }
          : { role: m.role as 'user' | 'assistant', content: m.content }
      );

      const resp = await fetch(CHAT_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ messages: apiMessages, stream: true }),
      });
      if (controller.signal.aborted) return;

      if (resp.status === 429) {
        const data = await resp.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (data?.limit_reached) {
          toast.error('Arc is busy. Try again in a moment.', { duration: 5000 });
        } else {
          toast.error('Rate limit reached. Try again in a moment.');
        }
        setIsLoading(false);
        return;
      }
      if (resp.status === 402) { toast.error('AI credits exhausted.'); setIsLoading(false); return; }

      if (!resp.ok) {
        const data = await resp.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (data?.content) {
          const finalMsgs = [...newMessages, { role: 'assistant' as const, content: data.content }];
          setMessages(finalMsgs);
          setIsLoading(false);
          const id = await saveConversation(finalMsgs, activeConvoId);
          if (id) setActiveConvoId(id);
          loadConversations();
          return;
        }
        throw new Error('AI request failed');
      }

      const contentType = resp.headers.get('content-type') || '';
      if (contentType.includes('text/event-stream') && resp.body) {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let textBuffer = '';
        let streamDone = false;

        setMessages(prev => [...prev, { role: 'assistant', content: '' }]);

        while (!streamDone) {
          const { done, value } = await reader.read();
          if (controller.signal.aborted) return;
          if (done) break;
          textBuffer += decoder.decode(value, { stream: true });

          let newlineIndex: number;
          while ((newlineIndex = textBuffer.indexOf('\n')) !== -1) {
            let line = textBuffer.slice(0, newlineIndex);
            textBuffer = textBuffer.slice(newlineIndex + 1);
            if (line.endsWith('\r')) line = line.slice(0, -1);
            if (line.startsWith(':') || line.trim() === '') continue;
            if (!line.startsWith('data: ')) continue;
            const jsonStr = line.slice(6).trim();
            if (jsonStr === '[DONE]') { streamDone = true; break; }
            try {
              const parsed = JSON.parse(jsonStr);
              const content = parsed.choices?.[0]?.delta?.content as string | undefined;
              if (content) {
                assistantContent += content;
                setMessages(prev => {
                  const updated = [...prev];
                  updated[updated.length - 1] = { role: 'assistant', content: assistantContent };
                  return updated;
                });
              }
            } catch {
              textBuffer = line + '\n' + textBuffer;
              break;
            }
          }
        }
        if (textBuffer.trim()) {
          const remainingLine = textBuffer.trim();
          if (remainingLine.startsWith('data: ') && remainingLine.slice(6).trim() !== '[DONE]') {
            try {
              const parsed = JSON.parse(remainingLine.slice(6).trim());
              const content = parsed.choices?.[0]?.delta?.content as string | undefined;
              if (content) {
                assistantContent += content;
                setMessages(prev => {
                  const updated = [...prev];
                  updated[updated.length - 1] = { role: 'assistant', content: assistantContent };
                  return updated;
                });
              }
            } catch { /* ignore */ }
          }
        }
        const finalMsgs = [...newMessages, { role: 'assistant' as const, content: assistantContent }];
        const id = await saveConversation(finalMsgs, activeConvoId);
        if (id) setActiveConvoId(id);
        loadConversations();
      } else {
        const data = await resp.json();
        if (controller.signal.aborted) return;
        const aiText = data.content || data.choices?.[0]?.message?.content || '';
        const finalMsgs = [...newMessages, { role: 'assistant' as const, content: aiText }];
        setMessages(finalMsgs);
        const id = await saveConversation(finalMsgs, activeConvoId);
        if (id) setActiveConvoId(id);
        loadConversations();
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (!ephemeral) console.error('Arc error:', error);
      setMessages(prev => [
        ...prev.filter(m => !(m.role === 'assistant' && m.content === '')),
        { role: 'assistant', content: 'Something went wrong. Please try again.' },
      ]);
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;
    streamChat(input.trim());
    setInput('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(e); }
  };

  const handleQuickPrompt = (prompt: typeof QUICK_PROMPTS[number]) => {
    if ('dynamic' in prompt && prompt.dynamic) {
      setShowTemplates(true);
      return;
    }
    const includeContext = prompt.requiresContent !== undefined;
    streamChat(prompt.prompt, includeContext);
  };

  const handleTemplate = async (templateId: string) => {
    const template = getNoteTemplate(templateId);
    if (!template || isLoading) return;
    setShowTemplates(false);
    const nextMessages: Message[] = [
      ...messages,
      { role: 'user', content: `Give me a blank ${template.label.toLowerCase()} to fill out.` },
      { role: 'assistant', content: template.content },
    ];
    setMessages(nextMessages);
    const id = await saveConversation(nextMessages, activeConvoId);
    if (id) setActiveConvoId(id);
    loadConversations();
  };

  const formatToHtml = (text: string): string => {
    const applyInline = (s: string) => s
      .replace(/\*\*\*(.+?)\*\*\*/g, '<b><i>$1</i></b>')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/\*(.+?)\*/g, '<i>$1</i>');
    const lines = text.split('\n');
    const blocks: string[] = [];
    let paraLines: string[] = [];
    let listItems: string[] = [];
    let listType: 'ul' | 'ol' | null = null;

    const flushPara = () => {
      if (paraLines.length > 0) {
        blocks.push(`<p>${paraLines.join('<br>')}</p>`);
        paraLines = [];
      }
    };
    const flushList = () => {
      if (listItems.length > 0 && listType) {
        blocks.push(`<${listType}>${listItems.join('')}</${listType}>`);
        listItems = [];
        listType = null;
      }
    };

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed === '') {
        flushPara();
        flushList();
      } else if (/^#{1,3}\s/.test(trimmed)) {
        flushPara();
        flushList();
        const level = trimmed.startsWith('### ') ? 'h3' : trimmed.startsWith('## ') ? 'h2' : 'h1';
        blocks.push(`<${level}>${applyInline(trimmed.replace(/^#+\s/, '').trim())}</${level}>`);
      } else if (/^\*\*[^*]+\*\*$/.test(trimmed)) {
        // Standalone bold line → treat as a heading (h2)
        flushPara();
        flushList();
        const headingText = trimmed.replace(/^\*\*/, '').replace(/\*\*$/, '').trim();
        blocks.push(`<h2>${headingText}</h2>`);
      } else if (trimmed.startsWith('> ') || trimmed.startsWith('"')) {
        flushPara();
        flushList();
        const quoteText = trimmed.startsWith('> ') ? trimmed.slice(2).trim() : trimmed;
        blocks.push(`<blockquote><p>${applyInline(quoteText)}</p></blockquote>`);
      } else if (/^[-*]\s+/.test(trimmed)) {
        flushPara();
        if (listType !== 'ul') { flushList(); listType = 'ul'; }
        listItems.push(`<li>${applyInline(trimmed.replace(/^[-*]\s+/, ''))}</li>`);
      } else if (/^\d+[.)]\s+/.test(trimmed)) {
        flushPara();
        if (listType !== 'ol') { flushList(); listType = 'ol'; }
        listItems.push(`<li>${applyInline(trimmed.replace(/^\d+[.)]\s+/, ''))}</li>`);
      } else if (trimmed === '---' || trimmed === '***') {
        flushPara();
        flushList();
        // Skip separators
      } else {
        flushList();
        paraLines.push(applyInline(trimmed));
      }
    }
    flushPara();
    flushList();
    return blocks.join('');
  };

  const extractNoteContent = (content: string): string => {
    return content
      .replace(/^(here'?s?\s+(a|your|the)\s+.*?[:\n]|sure[!,.]?\s*.*?[:\n]|absolutely[!,.]?\s*.*?[:\n])/i, '')
      .replace(/\n*(remember,?\s+i'?m?\s+just\s+arc.*$)/i, '')
      .trim();
  };

  const isChecklistResponse = (text: string): boolean => {
    const lines = text.split('\n').filter(l => l.trim());
    const checklistLines = lines.filter(l => /^-\s*\[([ x])\]\s+/.test(l.trim()));
    return checklistLines.length >= 2;
  };

  const parseChecklist = (text: string): { title: string; items: { content: string; completed: boolean }[] } => {
    const lines = text.split('\n').filter(l => l.trim());
    let title = '';
    const items: { content: string; completed: boolean }[] = [];
    for (const line of lines) {
      const match = line.trim().match(/^-\s*\[([ x])\]\s+(.+)/);
      if (match) {
        items.push({ content: match[2].trim(), completed: match[1] === 'x' });
      } else if (!title && items.length === 0) {
        title = line.replace(/^#+\s*/, '').replace(/\*+/g, '').trim();
      }
    }
    return { title: title || 'Checklist', items };
  };

  const applyToNote = (content: string) => {
    const noteOnly = extractNoteContent(content);

    // Check if this is a checklist response
    if (isChecklistResponse(noteOnly) && onCreateChecklist) {
      const { title, items } = parseChecklist(noteOnly);
      onCreateChecklist(title, items);
      toast.success('Checklist created from Arc');
      return;
    }

    const html = formatToHtml(noteOnly);
    if (onContentReplace) {
      onContentReplace(html);
      toast.success('Applied to note');
    } else if (onCreateNote) {
      // Extract title: use first heading or first line, strip markdown
      const lines = noteOnly.split('\n');
      let titleLine = '';
      for (const l of lines) {
        const t = l.trim();
        if (t) {
          titleLine = t.replace(/^#+\s*/, '').replace(/\*+/g, '').trim();
          break;
        }
      }
      const title = titleLine.length > 60 ? titleLine.substring(0, 57) + '...' : titleLine;

      // Remove the first line from HTML since it becomes the title
      // Find and remove the first block element
      const htmlWithoutTitle = html.replace(/^<(h[1-3]|p)>[^<]*<\/\1>/, '').trim();

      onCreateNote(htmlWithoutTitle || html, title);
      toast.success('Note created from Arc');
    }
  };

  const getApplyLabel = (content: string): string => {
    if (onContentReplace) return 'Apply to Note';
    const noteOnly = extractNoteContent(content);
    if (isChecklistResponse(noteOnly) && onCreateChecklist) return 'Create Checklist';
    return 'Create Note';
  };

  const applyOneEdit = (edit: ArcEdit) => {
    if (!onContentReplace) return;
    const next = applySurgicalEdit(noteContent, edit.find, ephemeral ? sanitizePrivateNoteContent(edit.replace) : edit.replace);
    if (!next) {
      toast.error("Couldn't find that text in the note anymore.");
      return;
    }
    onContentReplace(next);
    setAppliedEdits(prev => new Set(prev).add(edit.id));
    toast.success('Edit applied');
  };

  const applyAllEdits = (edits: ArcEdit[]) => {
    if (!onContentReplace) return;
    const pending = edits.filter(e => !appliedEdits.has(e.id));
    const { html, applied, missed } = applySurgicalEdits(noteContent, ephemeral
      ? pending.map(edit => ({ ...edit, replace: sanitizePrivateNoteContent(edit.replace) }))
      : pending);
    if (!applied) {
      toast.error("Couldn't find that text in the note anymore.");
      return;
    }
    onContentReplace(html);
    setAppliedEdits(prev => {
      const next = new Set(prev);
      pending.forEach(e => next.add(e.id));
      return next;
    });
    toast.success(missed ? `${applied} edits applied, ${missed} skipped` : `${applied} edit${applied > 1 ? 's' : ''} applied`);
  };


  const mdComponents = {
    p: ({ children }: any) => <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>,
    strong: ({ children }: any) => <strong className="font-semibold text-accent">{children}</strong>,
    em: ({ children }: any) => <em className="italic opacity-85">{children}</em>,
    ul: ({ children }: any) => <ul className="list-disc list-inside mb-2 space-y-1">{children}</ul>,
    ol: ({ children }: any) => <ol className="list-decimal list-inside mb-2 space-y-1">{children}</ol>,
    li: ({ children }: any) => <li className="opacity-90">{children}</li>,
    code: ({ children }: any) => (
      <code className="px-1.5 py-0.5 rounded text-xs font-mono bg-accent/10 text-accent">
        {children}
      </code>
    ),
    ...(ephemeral ? { img: () => null } : {}),
    a: ({ href, children }: any) => ephemeral ? <span>{children}</span> : (
      <a href={href} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">{children}</a>
    ),
    blockquote: ({ children }: any) => (
      <blockquote className="pl-3 italic my-2 opacity-80 border-l-2 border-accent">{children}</blockquote>
    ),
  };

  return createPortal(
    <>
      {/* Note pages hide the mobile nav, so the launcher supplies its own fade. */}
      {isNotePage && !isOpen && <div aria-hidden="true" className="arc-mobile-dock-scrim fixed inset-x-0 bottom-0 z-[49] md:hidden" />}
      {/* FAB Button */}
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className={cn(
            "arc-launcher fixed right-5 z-[60] group flex h-14 w-14 items-center justify-center md:bottom-5"
          )}
          aria-label="Chat with Arc"
        >
          <img
            src={arcAiLogo.url}
            alt="Arc AI"
            width={768}
            height={768}
            className="h-12 w-12 object-contain transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none"
            style={{ filter: 'drop-shadow(0 4px 16px hsla(var(--accent) / 0.25))' }}
          />
        </button>
      )}

      {/* Overlay */}
      {isOpen && (
        <div
          className="fixed left-0 right-0 z-[9999] flex items-end justify-center bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
          style={{ top: vpStyle.top ?? 0, height: vpStyle.height ?? '100dvh' }}
          onClick={(e) => { if (e.target === e.currentTarget) setIsOpen(false); }}
        >
          <div
            className="w-full max-w-lg flex flex-col animate-in slide-in-from-bottom duration-300 rounded-t-[20px] bg-card border border-border/50 border-b-0"
            style={{
              height: 'min(70vh, 600px)',
              boxShadow: '0 -25px 60px rgba(0, 0, 0, 0.5)',
            }}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3.5 shrink-0 bg-muted/50 rounded-t-[20px] border-b border-border/30">
              <div className="flex items-center gap-2.5">
                {showHistory ? (
                  <button onClick={() => setShowHistory(false)} className="w-7 h-7 rounded-full flex items-center justify-center bg-muted text-muted-foreground">
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <div className="relative">
                    <div className="w-12 h-12 flex items-center justify-center">
                       <img src={isLoading ? arcMascotPencil.url : arcAiLogo.url} alt={isLoading ? "Arc thinking" : "Arc AI"} width={768} height={768} className="h-12 w-12 object-contain" />
                    </div>
                    <div className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-card bg-green-500" />
                  </div>
                )}
                <div className="flex flex-col">
                  <span className="text-sm font-semibold tracking-tight text-foreground">
                    {showHistory ? 'Chat History' : <><span className="font-light">Arc</span> AI</>}
                  </span>
                  {!showHistory && (
                    <span className="text-[10px] leading-none text-muted-foreground">
                      Powered by Terra 6.1
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {!ephemeral && !showHistory && (
                  <button onClick={() => setShowHistory(true)} className="w-7 h-7 rounded-full flex items-center justify-center bg-muted/80 text-muted-foreground hover:scale-110 transition-all" title="Chat history">
                    <MessageSquare className="h-3.5 w-3.5" />
                  </button>
                )}
                {!showHistory && messages.length > 0 && (
                  <button onClick={handleNewChat} className="w-7 h-7 rounded-full flex items-center justify-center bg-muted/80 text-muted-foreground hover:scale-110 transition-all" title="New chat">
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                )}
                <button onClick={() => setIsOpen(false)} className="w-7 h-7 rounded-full flex items-center justify-center bg-muted/80 text-muted-foreground hover:scale-110 transition-all">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {ephemeral && <p className="px-5 py-2 text-xs text-muted-foreground border-b border-border/30">
              Sending a request shares the unlocked note text with Arc AI. This chat isn’t saved to history.
            </p>}
            {showHistory ? (
              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2" style={{ scrollbarWidth: 'thin' }}>
                {conversations.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-center">
                    <MessageSquare className="h-8 w-8 mb-3 opacity-20 text-muted-foreground" />
                    <p className="text-xs text-muted-foreground">No chat history yet</p>
                  </div>
                ) : (
                  conversations.map(convo => (
                    <button
                      key={convo.id}
                      onClick={() => handleLoadConvo(convo)}
                      className="w-full text-left px-4 py-3 rounded-xl transition-all duration-200 hover:scale-[1.01] flex items-center gap-3 group bg-muted/40 border border-border/30 hover:border-accent/20"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-medium truncate text-foreground">{convo.title || 'Untitled chat'}</p>
                        <p className="text-[10px] mt-0.5 text-muted-foreground">
                          {convo.messages.length} messages · {new Date(convo.updated_at).toLocaleDateString()}
                        </p>
                      </div>
                      <button
                        onClick={(e) => handleDeleteConvo(convo.id, e)}
                        className="opacity-0 group-hover:opacity-100 w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition-all hover:scale-110 bg-destructive/15 text-destructive"
                        title="Delete chat"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </button>
                  ))
                )}
              </div>
            ) : (
              <>
                {/* Messages */}
                <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3" style={{ scrollbarWidth: 'thin' }}>
                  {messages.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full text-center px-4 gap-4">
                      <div className="w-16 h-16 flex items-center justify-center">
                          <img src={arcAiLogo.url} alt="Arc AI" width={768} height={768} className="h-16 w-16 object-contain" />
                      </div>
                      <div>
                        <p className="text-sm font-medium mb-1 text-foreground">
                          Hey! I'm <span className="text-accent">Arc</span>.
                        </p>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          Your writing assistant. I'll help you brainstorm, edit, and craft great notes.
                        </p>
                      </div>
                      {showTemplates ? (
                        <div className="w-full space-y-2 animate-in fade-in duration-200">
                          <p className="text-xs text-muted-foreground">Pick something useful. No blog posts.</p>
                          <div className="grid grid-cols-2 gap-2">
                            {NOTE_TEMPLATES.map(template => (
                              <button key={template.id} onClick={() => handleTemplate(template.id)} className="rounded-xl border border-border/50 bg-muted p-3 text-left transition-colors hover:border-accent/40">
                                <span className="block text-xs font-medium text-foreground">{template.label}</span>
                                <span className="mt-1 block text-[11px] leading-relaxed text-muted-foreground">{template.description}</span>
                              </button>
                            ))}
                          </div>
                          <button onClick={() => setShowTemplates(false)} className="text-xs text-muted-foreground underline underline-offset-4">Back to suggestions</button>
                        </div>
                      ) : <div className="flex flex-wrap justify-center gap-1.5 mt-2">
                        {QUICK_PROMPTS.map((p) => (
                          <button
                            key={p.label}
                            onClick={() => handleQuickPrompt(p)}
                            disabled={isLoading || (p.requiresContent && !hasContext)}
                            className="px-3 py-1.5 rounded-full text-[11px] font-medium transition-all duration-200 hover:scale-105 disabled:opacity-40 disabled:cursor-not-allowed bg-muted border border-border/50 text-muted-foreground hover:border-accent/30"
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>}
                    </div>
                  ) : (
                    messages.map((msg, i) => (
                      <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                        {msg.role === 'assistant' && (
                          <div className="w-12 h-12 shrink-0 mr-2 mt-1 flex items-center justify-center">
                             <img src={arcAiLogo.url} alt="Arc AI" width={768} height={768} className="h-12 w-12 object-contain" />
                          </div>
                        )}
                        <div
                          className={`max-w-[80%] px-3.5 py-2.5 text-[13px] leading-relaxed ${
                            msg.role === 'user'
                              ? 'rounded-[18px] rounded-br-md bg-accent text-accent-foreground shadow-md'
                              : 'rounded-[18px] rounded-bl-md bg-muted text-foreground border border-border/30'
                          }`}
                        >
                          {msg.role === 'assistant' ? (
                            (() => {
                              const { edits, cleaned } = parseArcEdits(msg.content);
                              const hasEdits = edits.length > 0 && !!onContentReplace;
                              return (
                                <>
                                  <ReactMarkdown
                                    skipHtml={ephemeral}
                                    components={mdComponents}
                                    remarkPlugins={[remarkGfm]}
                                    rehypePlugins={ephemeral ? [rehypeSanitize] : [rehypeRaw, rehypeSanitize]}
                                  >
                                    {hasEdits ? cleaned : msg.content}
                                  </ReactMarkdown>

                                  {hasEdits && !isLoading && (
                                    <div className="mt-2.5 space-y-1.5">
                                      {edits.map((edit) => {
                                        const done = appliedEdits.has(edit.id);
                                        return (
                                          <div
                                            key={edit.id}
                                            className={`rounded-xl border p-2.5 transition-opacity ${done ? 'opacity-50 border-border/30' : 'border-accent/25 bg-accent/5'}`}
                                          >
                                            {edit.reason && (
                                              <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1.5">{edit.reason}</div>
                                            )}
                                            <div className="text-[12px] leading-snug line-through opacity-60">{edit.find}</div>
                                            <div
                                              className="text-[12px] leading-snug mt-1 text-foreground"
                                              dangerouslySetInnerHTML={{ __html: edit.replace ? (ephemeral ? sanitizePrivateNoteContent(edit.replace) : sanitizeForDisplay(edit.replace)) : '<em>(removed)</em>' }}
                                            />
                                            <button
                                              onClick={() => applyOneEdit(edit)}
                                              disabled={done}
                                              className="mt-2 px-2.5 py-1 rounded-full text-[10px] font-medium transition-all hover:scale-105 disabled:hover:scale-100 bg-accent/15 border border-accent/25 text-accent disabled:opacity-60"
                                            >
                                              {done ? 'Applied' : 'Apply this'}
                                            </button>
                                          </div>
                                        );
                                      })}
                                      {edits.length > 1 && (
                                        <button
                                          onClick={() => applyAllEdits(edits)}
                                          className="px-3 py-1 rounded-full text-[10px] font-medium transition-all hover:scale-105 bg-accent text-accent-foreground"
                                        >
                                          Apply all {edits.length}
                                        </button>
                                      )}
                                    </div>
                                  )}

                                  {!hasEdits && !isLoading && msg.content && i === messages.length - 1 && (!ephemeral || onContentReplace) && (
                                    <button
                                      onClick={() => applyToNote(msg.content)}
                                      className="mt-2 px-3 py-1 rounded-full text-[10px] font-medium transition-all hover:scale-105 bg-accent/15 border border-accent/25 text-accent"
                                    >
                                      {getApplyLabel(msg.content)}
                                    </button>
                                  )}
                                </>
                              );
                            })()
                          ) : (
                            msg.content
                          )}
                        </div>
                      </div>
                    ))
                  )}
                  {isLoading && messages[messages.length - 1]?.role === 'user' && (
                    <div className="flex justify-start">
                      <div className="w-12 h-12 shrink-0 mr-2 mt-1 flex items-center justify-center">
                          <img src={arcMascotPencil.url} alt="Arc thinking" width={768} height={768} className="h-12 w-12 object-contain" />
                      </div>
                      <div className="px-3.5 py-2.5 rounded-[18px] rounded-bl-md bg-muted border border-border/30">
                        <div className="flex items-center gap-1.5">
                          <div className="flex gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce" style={{ animationDelay: '0ms' }} />
                            <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce" style={{ animationDelay: '150ms' }} />
                            <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce" style={{ animationDelay: '300ms' }} />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Input */}
                <form onSubmit={handleSubmit} className="px-3 pt-2 pb-[max(16px,env(safe-area-inset-bottom))] shrink-0">
                  <div className="flex items-end gap-2 rounded-full px-3 bg-background/85 backdrop-blur-xl border border-border/50 shadow-lg">
                    <textarea
                      ref={inputRef}
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder="Message Arc..."
                      disabled={isLoading}
                      rows={1}
                      className="flex-1 bg-transparent border-none outline-none resize-none text-[16px] sm:text-[14px] py-2.5 leading-5 placeholder:opacity-40 text-foreground"
                      style={{ minHeight: '36px', maxHeight: '80px', scrollbarWidth: 'none' }}
                    />
                    <button
                      type="submit"
                      disabled={isLoading || !input.trim()}
                      className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center my-1 transition-all duration-200 ${
                        input.trim()
                          ? 'bg-accent text-accent-foreground shadow-md cursor-pointer'
                          : 'bg-muted text-muted-foreground cursor-not-allowed'
                      }`}
                    >
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </>,
    document.body
  );
}
