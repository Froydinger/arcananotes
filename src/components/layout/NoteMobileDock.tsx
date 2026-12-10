import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import * as Popover from '@radix-ui/react-popover';
import { ChevronUp } from 'lucide-react';
import { appNavigationItems, type AppNavigationPath } from './navigationItems';
import { useMobileKeyboardOpen } from '@/hooks/useMobileKeyboardOpen';

export function NoteMobileDock({ onNavigate, disabled = false }: {
  onNavigate: (path: AppNavigationPath) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const keyboardOpen = useMobileKeyboardOpen();

  useEffect(() => {
    if (keyboardOpen || disabled) setOpen(false);
  }, [keyboardOpen, disabled]);

  if (keyboardOpen) return null;

  return createPortal(
    <>
      <div aria-hidden="true" className="arc-mobile-dock-scrim arc-note-dock-scrim fixed inset-x-0 bottom-0 z-50 md:hidden" />
      <Popover.Root open={open && !disabled} onOpenChange={setOpen}>
        <Popover.Trigger
          type="button"
          disabled={disabled}
          aria-label={open ? 'Close note navigation' : 'Open note navigation'}
          className="arc-note-dock-trigger fixed left-4 z-[60] grid h-11 w-11 place-items-center rounded-full border border-border/40 bg-background/75 text-foreground shadow-sm backdrop-blur-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 md:hidden"
        >
          <ChevronUp aria-hidden="true" className={`h-4 w-4 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="top"
            align="start"
            sideOffset={10}
            collisionPadding={12}
            aria-label="Note navigation"
            className="z-[65] rounded-2xl border border-border/60 bg-popover/90 p-2 text-popover-foreground shadow-xl backdrop-blur-xl outline-none data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:slide-in-from-bottom-1 motion-reduce:animate-none md:hidden"
          >
            <nav aria-label="App pages" className="flex gap-1">
              {appNavigationItems.map(({ path, icon: Icon, label }) => (
                <button
                  key={path}
                  type="button"
                  onClick={() => { setOpen(false); onNavigate(path); }}
                  className="flex min-h-12 min-w-14 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-xs font-medium text-foreground hover:bg-accent/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Icon aria-hidden="true" className="h-[18px] w-[18px]" />
                  {label}
                </button>
              ))}
            </nav>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </>,
    document.body
  );
}
