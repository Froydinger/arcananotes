import { useLocation, useNavigate } from 'react-router-dom';
import { appNavigationItems } from './navigationItems';
import { useMobileKeyboardOpen } from '@/hooks/useMobileKeyboardOpen';
import { useNotes } from '@/contexts/NoteContext';
import { useIsMobile } from '@/hooks/use-mobile';
import { useSidebar } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { CreateNoteMenu } from '@/components/notes/CreateNoteMenu';
import { NoteType } from "@/types/sharing";

export function BottomNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const { addNote, setCurrentNote } = useNotes();
  const isMobile = useIsMobile();
  const { state, toggleSidebar } = useSidebar();
  const isKeyboardOpen = useMobileKeyboardOpen();

  const isActive = (path: string) => {
    if (path === '/home') {
      return location.pathname === '/home' || location.pathname.startsWith('/note/');
    }
    return location.pathname === path;
  };

  const handleCreateNote = async (noteType: NoteType = 'note') => {
    try {
      const newNote = await addNote(noteType);
      setCurrentNote(newNote);
      if (isMobile && state === "expanded") {
        toggleSidebar();
        await new Promise(resolve => setTimeout(resolve, 350));
      }
      navigate(`/note/${newNote.id}`);
    } catch (error) {
      console.error('Failed to create note:', error);
    }
  };

  const isNotePage = location.pathname.startsWith('/note/');

  return (
    <>
      {/* Mobile Bottom Navigation */}
      {!isNotePage && <nav className={cn(
        "fixed bottom-0 left-0 right-0 z-50 md:hidden transition-transform duration-300 overflow-visible pointer-events-none [&_button]:pointer-events-auto",
        isKeyboardOpen && "translate-y-full"
      )}>
        <div aria-hidden="true" className="arc-mobile-dock-scrim absolute inset-x-0 bottom-0" />
        {/* Navigation Items - Left aligned */}
        <div className="relative flex items-center justify-start px-4 gap-5 overflow-visible" style={{ paddingTop: '0.875rem', paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))' }}>
        {/* Navigation items */}

        {/* Other nav items */}
        {appNavigationItems.map((item) => (
          <button
            key={item.path}
            onClick={() => navigate(item.path)}
            className={cn(
              "flex items-center justify-center w-12 h-12 flex-shrink-0 rounded-full bg-background/60 backdrop-blur-md border border-border/30 hover:bg-secondary/80 hover:border-border/50 transition-all duration-200 shadow-sm glass-shimmer",
              isActive(item.path) && "border-accent/50 bg-accent/10"
            )}
            title={item.label}
          >
            <item.icon className={cn(
              "h-5 w-5 transition-transform duration-200",
              isActive(item.path) ? "text-accent scale-110" : "text-foreground"
            )} />
          </button>
        ))}
        </div>
      </nav>}

      {/* Desktop Left Sidebar */}
      <nav className="hidden md:flex fixed left-0 top-0 bottom-0 z-50 flex-col items-center gap-4 py-6 px-3 bg-background/60 backdrop-blur-md border-r border-border/30 pwa-sidebar-safe">
        <CreateNoteMenu direction="right" onCreate={handleCreateNote} className="ml-1" />

        <div className="w-full h-px bg-border/30 my-2" />

        {/* Navigation icons */}
        {appNavigationItems.map((item) => (
          <button
            key={item.path}
            onClick={() => navigate(item.path)}
            className={cn(
              "flex items-center justify-center w-12 h-12 flex-shrink-0 rounded-full bg-background/60 backdrop-blur-md border border-border/30 hover:bg-secondary/80 hover:border-border/50 transition-all duration-200 shadow-sm glass-shimmer",
              isActive(item.path) && "border-accent/50 bg-accent/10"
            )}
            title={item.label}
          >
            <item.icon className={cn(
              "h-5 w-5 transition-transform duration-200",
              isActive(item.path) ? "text-accent scale-110" : "text-foreground"
            )} />
          </button>
        ))}
      </nav>
    </>
  );
}
