import React, { useState, useEffect } from 'react';
import { formatDistanceToNow } from 'date-fns';

import { Note } from '@/contexts/NoteContext';
import { Card, CardContent, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Users, Eye, Edit, ArrowUpRight, Pin, Trash2, CheckSquare, Circle, CheckCircle2, Clock, Copy, MoreHorizontal, Lock } from 'lucide-react';
import type { NoteWithSharing, ChecklistItem } from '@/types/sharing';
import { useIsTouchDevice } from '@/hooks/use-touch-device';
import { useTitleFont } from '@/hooks/useTitleFont';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { useIsMobile } from '@/hooks/use-mobile';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { PinLockDialog } from './PinLockDialog';
import { supabase } from '@/integrations/supabase/client';

interface NoteCardProps {
  note: Note | NoteWithSharing;
  onShareClick?: (note: Note | NoteWithSharing) => void;
  isSelected?: boolean;
  onPress?: (note: Note | NoteWithSharing) => void;
  onOpen?: (note: Note | NoteWithSharing) => void;
  isPinned?: boolean;
  onTogglePin?: (note: Note | NoteWithSharing) => void;
  onDelete?: (note: Note | NoteWithSharing) => void;
  onDuplicate?: (note: Note | NoteWithSharing) => void;
}

export default function NoteCard({ note, onShareClick, isSelected = false, onPress, onOpen, isPinned = false, onTogglePin, onDelete, onDuplicate }: NoteCardProps) {
  const isMobile = useIsMobile();
  const [menuOpen, setMenuOpen] = useState(false);
  const titleFont = useTitleFont();
  const { isTouchDevice, isIOS } = useIsTouchDevice();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [lockOpen, setLockOpen] = useState(false);
  const locked = !!note.encrypted_payload;
  const [checklistItems, setChecklistItems] = useState<ChecklistItem[]>([]);

  const isChecklist = 'note_type' in note && note.note_type === 'checklist';

  // Load checklist items for checklist notes - with delay to prevent thundering herd
  useEffect(() => {
    if (!isChecklist || locked) { setChecklistItems([]); return; }
    
    // Small staggered delay based on note id to prevent all cards querying at once
    const delay = Math.random() * 200;
    const timeoutId = setTimeout(() => {
      supabase
        .from('checklist_items')
        .select('*')
        .eq('note_id', note.id)
        .order('position', { ascending: true })
        .limit(5)
        .then(({ data }) => {
          if (data) setChecklistItems(data as ChecklistItem[]);
        });
    }, delay);
    
    return () => clearTimeout(timeoutId);
  }, [note.id, isChecklist, locked]);

  // Check if this note is shared with the user (they don't own it)
  const isSharedWithUser = 'isSharedWithUser' in note && note.isSharedWithUser && !note.isOwnedByUser;

  // Check if this note is shared by the user (they own it and have shared it with others)
  const isSharedByUser = 'shares' in note && note.shares && note.shares.length > 0;

  const contentPreview = note.content
    ? note.content
        .replace(/<\/p>/gi, ' ')
        .replace(/<\/div>/gi, ' ')
        .replace(/<br\s*\/>?/gi, ' ')
        .replace(/<[^>]*>/g, '')
        .replace(/&lt;[^&]*&gt;/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\n+/g, ' ')
        .replace(/\r+/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim()
    : 'No content';

  // Variable content length for masonry effect
  const contentLength = note.content?.length || 0;
  const maxChars = contentLength > 300 ? 200 : contentLength > 150 ? 150 : 100;
  
  const truncatedContent = contentPreview.length > maxChars
    ? contentPreview.substring(0, maxChars) + '...'
    : contentPreview;

  return (
    <Card
      data-note-id={note.id}
      data-locked={locked || undefined}
      className={`
        cursor-pointer group relative overflow-hidden
        glass-card note-card-outline
        ${locked ? "locked-note-card" : ""}
        transition-all duration-350 ease-bounce-out
        h-[200px] flex flex-col
        ${!isTouchDevice ? 'hover:shadow-elevated-lg hover:-translate-y-1 hover:ring-1 hover:ring-accent/20' : ''}
        ${isSelected ? 'ring-2 ring-accent/40 shadow-glow' : ''}
      `}
      onClick={(e) => {
        e.stopPropagation();
        if (isIOS) {
          // iOS: Always open immediately to avoid triple tap issues
          onOpen?.(note);
        } else if (isTouchDevice && isSelected) {
          // Android/Other touch devices: Second tap opens note
          onOpen?.(note);
        } else {
          // First tap on touch devices, or any tap on non-touch devices
          onPress?.(note);
          if (!isTouchDevice) {
            // On non-touch devices, open immediately
            onOpen?.(note);
          }
        }
      }}
    >
      {/* Gradient overlay for depth */}
      <div className="absolute inset-0 bg-gradient-to-br from-accent/[0.03] via-transparent to-primary/[0.02] pointer-events-none" />
      
      {/* Shimmer effect on hover */}
      <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none">
        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/5 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-1000" />
      </div>

      {isMobile ? <>
        <Button variant="secondary" size="icon" aria-label="Note options" className="absolute top-2 right-2 h-11 w-11 rounded-full z-10 border border-border/30" onClick={e => { e.stopPropagation(); setMenuOpen(true); }}><MoreHorizontal className="h-5 w-5" /></Button>
        <Dialog open={menuOpen} onOpenChange={setMenuOpen}><DialogContent className="note-actions-sheet" onClick={e => e.stopPropagation()}>
          <DialogHeader className="text-left"><DialogTitle>Note options</DialogTitle><DialogDescription className="truncate">{note.title}</DialogDescription></DialogHeader>
          <div className="space-y-1">
            {onDuplicate && <button disabled={locked} className="note-action" onClick={() => { setMenuOpen(false); onDuplicate(note); }}><Copy className="h-5 w-5" />Copy note</button>}
            {onTogglePin && <button className="note-action" onClick={() => { setMenuOpen(false); onTogglePin(note); }}><Pin className="h-5 w-5" />{isPinned ? 'Unpin note' : 'Pin note'}</button>}
            {note.isOwnedByUser && <button className="note-action" onClick={() => { setMenuOpen(false); locked ? onOpen?.(note) : setLockOpen(true); }}><Lock className="h-5 w-5" />{locked ? 'Unlock note' : 'Lock with PIN'}</button>}
            {onDelete && <button className="note-action text-destructive border-t border-border" onClick={() => { setMenuOpen(false); setDeleteOpen(true); }}><Trash2 className="h-5 w-5" />Delete note</button>}
          </div>
        </DialogContent></Dialog>
      </> : <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="icon" aria-label="Note options" className="absolute top-3 right-3 h-8 w-8 rounded-full z-10 border border-border/30" onClick={e => e.stopPropagation()}>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-52 p-2 [&_[role=menuitem]]:min-h-11 [&_[role=menuitem]]:text-sm" align="end" onClick={e => e.stopPropagation()}>
          {onDuplicate && <DropdownMenuItem disabled={locked} onSelect={() => onDuplicate(note)}><Copy className="h-4 w-4 mr-2" />Copy note</DropdownMenuItem>}
          {onTogglePin && <DropdownMenuItem onSelect={() => onTogglePin(note)}><Pin className="h-4 w-4 mr-2" />{isPinned ? 'Unpin note' : 'Pin note'}</DropdownMenuItem>}
          {note.isOwnedByUser && <DropdownMenuItem onSelect={() => locked ? onOpen?.(note) : setLockOpen(true)}><Lock className="h-4 w-4 mr-2" />{locked ? 'Unlock note' : 'Lock with PIN'}</DropdownMenuItem>}
          {onDelete && <><DropdownMenuSeparator /><DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setDeleteOpen(true)}><Trash2 className="h-4 w-4 mr-2" />Delete note</DropdownMenuItem></>}
        </DropdownMenuContent>
      </DropdownMenu>}
      {isPinned && <Pin className="absolute bottom-3 right-20 h-3.5 w-3.5 text-muted-foreground" fill="currentColor" aria-label="Pinned note" />}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent onClick={e => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>Permanently Delete Note</AlertDialogTitle>
            <AlertDialogDescription>This permanently deletes the note and cannot be undone.{locked ? ' No PIN is needed.' : ''}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={e => { e.stopPropagation(); onDelete?.(note); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete Forever</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {lockOpen && <PinLockDialog note={note} open={lockOpen} onOpenChange={setLockOpen} />}

      {/* Share button */}
      {onShareClick && !locked && (
        <Button
          variant="ghost"
          size="sm"
          className={`
            absolute bottom-3 right-12 h-7 w-7 rounded-full p-0 z-10
            glass backdrop-blur-md border-border/30
            hover:bg-accent/10 hover:border-accent/30
            transition-all duration-250 ease-bounce-out
            ${isSelected ? 'opacity-100 pointer-events-auto' : 'opacity-0 group-hover:opacity-100 group-hover:pointer-events-auto'}
            hover:scale-110
          `}
          onClick={(e) => {
            e.stopPropagation();
            onShareClick(note);
          }}
        >
          <Users className="h-3.5 w-3.5" />
        </Button>
      )}

      {/* Quick open arrow */}
      <Button
        variant="secondary"
        size="sm"
        className={`
          absolute bottom-3 right-3 h-7 w-7 rounded-full p-0 z-10
          bg-accent/20 backdrop-blur-md border border-accent/30
          text-accent hover:bg-accent hover:text-accent-foreground
          transition-all duration-250 ease-bounce-out
          ${isSelected ? 'opacity-100 pointer-events-auto' : 'opacity-0 group-hover:opacity-100 group-hover:pointer-events-auto'}
          hover:scale-110 hover:shadow-glow
        `}
        aria-label="Open note"
        onClick={(e) => {
          e.stopPropagation();
          onOpen?.(note);
        }}
      >
        <ArrowUpRight className="h-3.5 w-3.5" />
      </Button>

      <CardContent className={`p-5 transition-all duration-300 ${!isTouchDevice ? 'group-hover:translate-y-[-1px]' : ''} select-none relative flex-1 min-h-0 overflow-hidden`}>
        {/* Shared note tags at top of content */}
        {isSharedWithUser && (
          <Badge
            variant="secondary"
            className="h-6 px-2.5 text-xs flex items-center gap-1.5 mb-3 w-fit rounded-full glass bg-accent/10 text-accent border-accent/20"
          >
            {('userPermission' in note && note.userPermission === 'read') ? (
              <Eye className="h-3 w-3" />
            ) : (
              <Edit className="h-3 w-3" />
            )}
            Shared With Me
          </Badge>
        )}

        {isSharedByUser && (
          <Badge
            variant="secondary"
            className="h-6 px-2.5 text-xs flex items-center gap-1.5 mb-3 w-fit rounded-full glass bg-accent/10 text-accent border-accent/20"
          >
            <Users className="h-3 w-3" />
            I Shared
          </Badge>
        )}

        <div className="flex items-center gap-2 mb-3 pr-10">
          {locked ? <Lock className="h-4 w-4 text-lock-gold flex-shrink-0" /> : ('note_type' in note && note.note_type === 'checklist') && (
            <CheckSquare className="h-4 w-4 text-accent/70 flex-shrink-0" />
          )}
          <h3 className={`
            font-display font-semibold text-lg
            break-words overflow-wrap-anywhere leading-tight
            text-foreground transition-colors duration-300
            dynamic-title-font line-clamp-1
            ${!isTouchDevice ? 'group-hover:text-accent' : ''}
          `}>
            {note.title || (('note_type' in note && note.note_type === 'checklist') ? "Untitled Checklist" : "Untitled Note")}
          </h3>
        </div>

        {locked ? <p className="text-sm text-muted-foreground">Encrypted. Enter your PIN to open.</p> : isChecklist ? (
          <div className="space-y-2 overflow-hidden">
            {checklistItems.length > 0 ? (
              checklistItems.slice(0, 3).map((item) => (
                <div key={item.id} className="flex items-center gap-2.5 text-sm">
                  {item.completed ? (
                    <CheckCircle2 className="h-4 w-4 text-accent flex-shrink-0" />
                  ) : (
                    <Circle className="h-4 w-4 text-muted-foreground/40 flex-shrink-0" />
                  )}
                  <span className={`truncate ${item.completed ? 'line-through text-muted-foreground/50' : 'text-foreground/80'}`}>
                    {item.content || 'Empty item'}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground/50 italic">No items yet</p>
            )}
            {checklistItems.length > 3 && (
              <p className="text-xs text-muted-foreground/40 pl-6">+{checklistItems.length - 3} more</p>
            )}
          </div>
        ) : (
          <p className={`
            text-sm text-muted-foreground/80 line-clamp-3
            ${!isTouchDevice ? 'group-hover:text-foreground/70' : ''}
            transition-colors duration-300 leading-relaxed
          `}>
            {truncatedContent}
          </p>
        )}
      </CardContent>

      <CardFooter className={`
        px-5 pb-4 pt-0 text-xs text-muted-foreground/60
        transition-all duration-300 mt-auto
        ${!isTouchDevice ? 'group-hover:text-muted-foreground/80' : ''}
      `}>
        <span className="flex items-center gap-1.5">
          <Clock className="h-3 w-3" />
          {formatDistanceToNow(new Date(note.updatedAt), { addSuffix: true })}
        </span>
      </CardFooter>
    </Card>
  );
}
