import { useEffect, useState, useRef, useCallback } from "react";
import { usePreferences } from "@/contexts/PreferencesContext";
import { useParams, useNavigate } from "react-router-dom";
import { useNotes } from "@/contexts/NoteContext";
import { supabase } from "@/integrations/supabase/client";
import NoteEditor from "@/components/notes/NoteEditor";
import ChecklistEditor from "@/components/notes/ChecklistEditor";
import { Button } from "@/components/ui/button";
import { ChevronLeft, Trash, Users, Eye, Edit, Undo2, Redo2, HelpCircle, Share, ImagePlus, Download } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ArcPanel } from "@/components/notes/ArcPanel";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { FeaturedImageUpload } from "@/components/notes/FeaturedImageUpload";
import { ExportMenu } from "@/components/notes/ExportMenu";
import { ShareManager } from "@/components/notes/ShareManager";
import { useAuth } from "@/contexts/AuthContext";
import { useNotifications } from "@/hooks/useNotifications";
import { handleNoteKeyboard } from "@/lib/viewport";
import { EncryptedNoteEditor } from "@/components/notes/EncryptedNoteEditor";
import { noteButtonClass, noteHeaderClass } from "@/components/notes/noteChrome";
import { useUndoRedo } from "@/hooks/useUndoRedo";
import { NoteMobileActions, type NoteMobileAction } from "@/components/notes/NoteMobileActions";
import { NoteMobileDock } from "@/components/layout/NoteMobileDock";
import type { AppNavigationPath } from "@/components/layout/navigationItems";


const NotePage = () => {
  const { id } = useParams<{ id: string }>();
  const { getNote, setCurrentNote, deleteNote, loading, updateNote, addNote } = useNotes();
  const navigate = useNavigate();
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const { user } = useAuth();
  const { preferences } = usePreferences();
  const { unreadCount } = useNotifications();
  const [showShareManager, setShowShareManager] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const pickerRef = useRef<(() => void) | null>(null);
  const pdfExportRef = useRef<(() => Promise<void>) | null>(null);
  
  const [aiReplacementFunction, setAiReplacementFunction] = useState<
    ((newContent: string, isSelectionReplacement: boolean) => void) | null
  >(null);
  const headerRef = useRef<HTMLElement>(null);
  const flushBeforeNavigateRef = useRef<(() => void) | null>(null);
  const leaveNote = (path: AppNavigationPath) => {
    flushBeforeNavigateRef.current?.();
    navigate(path);
  };
  const seededIdRef = useRef<string | null>(null);

  const note = getNote(id || "");

  // Simple undo/redo based on auto-save snapshots
  const { pushSnapshot, undo, redo, canUndo, canRedo, clearHistory } = useUndoRedo(
    note?.title || "",
    note?.content || ""
  );

  // Called by NoteEditor whenever a save happens
  const handleNoteSaved = useCallback((title: string, content: string) => {
    pushSnapshot(title, content);
  }, [pushSnapshot]);

  // Blur first so the editor accepts the restored content instead of guarding it as "being typed in"
  const applyHistoryState = useCallback(
    (state: { title: string; content: string } | null) => {
      if (!state || !note || note.encrypted_payload) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && active !== document.body) active.blur();
      updateNote(note.id, { title: state.title, content: state.content }, true);
    },
    [note, updateNote]
  );

  const handleUndo = useCallback(() => {
    applyHistoryState(undo());
  }, [undo, applyHistoryState]);

  const handleRedo = useCallback(() => {
    applyHistoryState(redo());
  }, [redo, applyHistoryState]);

  // Keyboard handling
  useEffect(() => {
    const cleanup = handleNoteKeyboard();
    return () => {
      cleanup();
    };
  }, []);

  // Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z drive the same history as the header buttons
  useEffect(() => {
    if (note?.encrypted_payload) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [handleUndo, handleRedo, note?.encrypted_payload]);

  useEffect(() => {
    if (note) {
      setCurrentNote(note);
    }

    return () => setCurrentNote(null);
  }, [id, note, setCurrentNote]);

  // Always start at top when opening a note + play enter transition (no autofocus)
  useEffect(() => {
    seededIdRef.current = null;
    clearHistory();
    if (document.activeElement && document.activeElement !== document.body) {
      (document.activeElement as HTMLElement).blur();
    }
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });

  }, [id]);

  // Seed the history with the note's loaded state so the first undo can return to it
  useEffect(() => {
    if (!note || seededIdRef.current === note.id) return;
    seededIdRef.current = note.id;
    clearHistory(note.title || "", note.content || "");
  }, [note, clearHistory]);

  const handleDelete = () => {
    if (id) {
      deleteNote(id);

      if (note?.isSharedWithUser && !note?.isOwnedByUser) {
        toast({
          title: "Access removed",
          description: "You no longer have access to this shared note.",
        });
      } else {
        toast({
          title: "Note deleted",
          description: "This note has been permanently deleted.",
        });
      }
      navigate("/home");
    }
  };

  const handleCopy = () => {
    if (!note) return;

    const contentElement = document.createElement("div");
    contentElement.innerHTML = note.content;

    const textContent = contentElement.textContent || contentElement.innerText || "";
    const cleanText = textContent.replace(/\s+/g, " ").trim();
    const plainText = `${note.title}\n\n${cleanText}`;

    navigator.clipboard
      .writeText(plainText)
      .then(() => {
        toast({
          title: "Copied to clipboard",
          description: "Note content copied to clipboard.",
        });
      })
      .catch((err) => {
        toast({
          title: "Copy failed",
          description: "Could not copy to clipboard.",
          variant: "destructive",
        });
        console.error("Copy failed:", err);
      });
  };

  const handleShare = async () => {
    if (!note) return;

    const contentElement = document.createElement("div");
    contentElement.innerHTML = note.content;
    const textContent = contentElement.textContent || contentElement.innerText || "";
    const cleanText = textContent.replace(/\s+/g, " ").trim();
    const plainText = `${note.title}\n\n${cleanText}`;

    try {
      if (navigator.share) {
        await navigator.share({
          title: note.title || "Untitled Note",
          text: plainText,
        });
      } else {
        handleCopy();
        toast({
          title: "No share functionality",
          description: "Content copied to clipboard instead.",
        });
      }
    } catch (error) {
      console.error("Share failed:", error);
    }
  };

  const handleFeaturedImageSet = (imageUrl: string) => {
    if (note) {
      updateNote(note.id, { featured_image: imageUrl }, true);
    }
  };

  if (!note) {
    return <div className="p-8">Note not found</div>;
  }

  if (note.encrypted_payload) return <EncryptedNoteEditor key={note.id} note={note} aiEnabled={preferences.aiEnabled} />;

  const isReadOnly = note.isSharedWithUser && note.userPermission === 'read';
  const canManageSharing = note.isOwnedByUser || note.isSharedWithUser;
  const deleteLabel = note.isSharedWithUser && !note.isOwnedByUser ? 'Remove access' : 'Delete note';
  const mobileActions: NoteMobileAction[] = [
    { label: 'Copy & share', icon: Share, onSelect: handleShare },
    { label: 'Export as PDF', icon: Download, onSelect: () => void pdfExportRef.current?.() },
    ...(!isReadOnly ? [{ label: note.featured_image ? 'Change cover image' : 'Add cover image', icon: ImagePlus, onSelect: () => pickerRef.current?.() }] : []),
    ...(canManageSharing ? [{ label: note.isOwnedByUser ? 'Collaborate' : 'Manage sharing', icon: Users, onSelect: () => setShowShareManager(true) }] : []),
    ...(!isReadOnly && note.note_type !== 'checklist' ? [{ label: 'How to use Arc Notes', icon: HelpCircle, onSelect: () => setShowHelp(true) }] : []),
    { label: deleteLabel, icon: Trash, onSelect: () => setShowDelete(true), destructive: true },
  ];

  return (
    <>
    <div
      key={id}
      className="min-h-[100dvh] md:pl-20"
    >
      <header
        ref={headerRef}
        data-note-header
        className={noteHeaderClass}
        style={{ position: "sticky", top: 0, zIndex: 100 }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => leaveNote("/home")}
              className={noteButtonClass}
              title="Back to notes"
            >
              <ChevronLeft className="h-5 w-5" />
            </Button>

            {note.isSharedWithUser && (
              <Badge variant="secondary" className="flex items-center gap-1 px-2">
                <Users className="h-3 w-3" />
                {note.userPermission === "read" ? <Eye className="h-3 w-3" /> : <Edit className="h-3 w-3" />}
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Undo/Redo buttons - only for editable notes */}
            {!isReadOnly && note.note_type !== "checklist" && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  className="h-10 w-10 p-0 bg-background/60 backdrop-blur-md border border-border/30 rounded-full hover:bg-accent/15 hover:text-accent hover:border-accent/40 transition-all duration-200 shadow-sm glass-shimmer disabled:opacity-30"
                  title="Undo"
                >
                  <Undo2 className="h-5 w-5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleRedo}
                  disabled={!canRedo}
                  className="h-10 w-10 p-0 bg-background/60 backdrop-blur-md border border-border/30 rounded-full hover:bg-accent/15 hover:text-accent hover:border-accent/40 transition-all duration-200 shadow-sm glass-shimmer disabled:opacity-30"
                  title="Redo"
                >
                  <Redo2 className="h-5 w-5" />
                </Button>
              </>
            )}


            <NoteMobileActions actions={mobileActions} />
            <div className="hidden md:contents">
            {/* Help button */}
            {!isReadOnly && note.note_type !== "checklist" && (
              <Dialog open={showHelp} onOpenChange={setShowHelp}>
                <DialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="md:order-first h-7 w-7 p-0 bg-background/40 backdrop-blur-md border border-border/20 rounded-full hover:bg-accent/15 hover:text-accent hover:border-accent/40 transition-all duration-200 shadow-sm opacity-50 hover:opacity-100"
                    title="How to use"
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                  </Button>
                </DialogTrigger>
                <DialogContent className="max-w-md max-h-[80vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle className="text-lg">How to use Arc Notes</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-4 text-sm text-muted-foreground">
                    <div>
                      <h3 className="font-semibold text-foreground mb-1">✍️ Formatting text</h3>
                      <p><strong>Highlight</strong> any text to bring up the format bar — bold, italic, heading, or paragraph.</p>
                    </div>
                    <div>
                      <h3 className="font-semibold text-foreground mb-1">⌨️ Slash commands</h3>
                      <p>Type <kbd className="px-1.5 py-0.5 rounded bg-muted text-foreground text-xs font-mono">/</kbd> at the start of a line to insert a heading, paragraph, or image. Use arrow keys + Enter to select.</p>
                    </div>
                    <div>
                      <h3 className="font-semibold text-foreground mb-1">🖼 Images — three ways</h3>
                      <ul className="space-y-2 mt-1">
                        <li><strong>Header image</strong> — Choose a cover image from Note actions on mobile, or tap the image icon in the desktop toolbar.</li>
                        <li><strong>Inline upload</strong> — Type <kbd className="px-1.5 py-0.5 rounded bg-muted text-foreground text-xs font-mono">/</kbd> → Image to upload a photo into your note body.</li>
                        <li><strong>AI generation</strong> — Highlight text, then tap the paintbrush in the format bar to generate an image. Also available through <kbd className="px-1.5 py-0.5 rounded bg-muted text-foreground text-xs font-mono">/</kbd> → Generate Image.</li>
                      </ul>
                    </div>
                    <div>
                      <h3 className="font-semibold text-foreground mb-1">↕️ Moving images</h3>
                      <p>Hover or tap an image to reveal arrow buttons — move it up or down between text blocks.</p>
                    </div>
                    <div>
                      <h3 className="font-semibold text-foreground mb-1">↩️ Undo / Redo</h3>
                      <p>Use the ↩ ↪ buttons in the header, or <kbd className="px-1.5 py-0.5 rounded bg-muted text-foreground text-xs font-mono">⌘Z</kbd> / <kbd className="px-1.5 py-0.5 rounded bg-muted text-foreground text-xs font-mono">⌘⇧Z</kbd>.</p>
                    </div>
                    <div>
                      <h3 className="font-semibold text-foreground mb-1">Archie, the AI Helper of Arc Notes</h3>
                      <p>Tap the Archie button in the bottom-right to chat, or highlight text and tap the smile-plus icon for focused edits.</p>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
            )}

            {/* Show people icon for owned notes (to share) or shared notes (to manage) */}
            {(note.isOwnedByUser || (note.isSharedWithUser && !note.isOwnedByUser)) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowShareManager(true)}
                className={noteButtonClass}
                title={note.isOwnedByUser ? "Share note" : "Manage sharing"}
              >
                <Users className="h-5 w-5" />
              </Button>
            )}

            <FeaturedImageUpload
              noteId={note.id}
              onImageSet={handleFeaturedImageSet}
              hasImage={!!note.featured_image}
              pickerRef={pickerRef}
            />

            <ExportMenu note={note} onShare={handleShare} pdfExportRef={pdfExportRef} />

            <AlertDialog open={showDelete} onOpenChange={setShowDelete}>
              <AlertDialogTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-10 w-10 p-0 bg-background/60 backdrop-blur-md border border-border/30 rounded-full text-destructive hover:bg-destructive/15 hover:border-destructive/40 transition-all duration-200 shadow-sm glass-shimmer"
                >
                  <Trash className="h-5 w-5" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle className="flex items-center gap-2">
                    {note.isSharedWithUser && !note.isOwnedByUser ? (
                      "Remove Access"
                    ) : (
                      <>
                        <Trash className="h-5 w-5 text-destructive" />
                        Permanently Delete Note
                      </>
                    )}
                  </AlertDialogTitle>
                  <AlertDialogDescription className="space-y-2">
                    {note.isSharedWithUser && !note.isOwnedByUser ? (
                      "Are you sure you want to remove your access to this shared note? You will no longer be able to view or edit it."
                    ) : (
                      <>
                        <span className="block font-medium text-destructive">⚠️ This action cannot be undone.</span>
                        <span className="block">This note will be permanently deleted. We don't have a Recently Deleted folder — once it's gone, it's gone forever.</span>
                      </>
                    )}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel className="btn-accessible">Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleDelete} className="bg-destructive hover:bg-destructive/90">
                    {note.isSharedWithUser && !note.isOwnedByUser ? "Remove Access" : "Delete Forever"}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            </div>
          </div>
        </div>
      </header>

      <div className="relative">
        {note.note_type === "checklist" ? (
          <ChecklistEditor note={note} />
        ) : (
          <NoteEditor
            note={note}
            onNoteSaved={handleNoteSaved}
            onAIContentReplace={(replacementFn) => setAiReplacementFunction(() => replacementFn)}
            aiEnabled={preferences.aiEnabled}
            flushBeforeNavigateRef={flushBeforeNavigateRef}
          />
        )}
      </div>

      {/* Share Manager - now accessible from persistent people icon */}
      {showShareManager && (
        <ShareManager
          isOpen={showShareManager}
          onClose={() => setShowShareManager(false)}
          note={note}
          onShareUpdate={() => {
            setShowShareManager(false);
            window.location.reload();
          }}
        />
      )}

    </div>

      <NoteMobileDock onNavigate={leaveNote} />
      {/* Arc AI Panel - outside transform context so position:fixed works correctly */}
      {preferences.aiEnabled && <ArcPanel
        noteId={note.id}
        noteContent={note.content}
        noteTitle={note.title}
        onContentReplace={(content) => {
          // Record the pre-AI state, then the applied state, so undo steps back to it
          pushSnapshot(note.title, note.content);
          updateNote(note.id, { content });
          pushSnapshot(note.title, content);
        }}
        onTitleReplace={(title) => {
          pushSnapshot(note.title, note.content);
          updateNote(note.id, { title });
          pushSnapshot(title, note.content);
        }}
        onCreateChecklist={async (title, items) => {
          const newNote = await addNote("checklist");
          if (newNote) {
            await updateNote(newNote.id, { title });
            const rows = items.map((item, i) => ({
              note_id: newNote.id,
              content: item.content,
              completed: item.completed,
              position: i,
            }));
            if (rows.length > 0) {
              await supabase.from('checklist_items').insert(rows);
            }
            navigate(`/note/${newNote.id}`);
          }
        }}
      />}
    </>
  );
};

export default NotePage;
