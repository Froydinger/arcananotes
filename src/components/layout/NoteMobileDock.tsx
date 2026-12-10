import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { appNavigationItems, type AppNavigationPath } from './navigationItems';
import { useMobileKeyboardOpen } from '@/hooks/useMobileKeyboardOpen';

const dockButton = 'grid h-11 w-11 place-items-center rounded-full border border-border/40 bg-background/75 text-foreground shadow-sm backdrop-blur-md hover:bg-accent/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

export function NoteMobileDock({ onNavigate, disabled = false }: {
  onNavigate: (path: AppNavigationPath) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const keyboardOpen = useMobileKeyboardOpen();
  const navId = useId();
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  const expanded = open && !disabled && !keyboardOpen;

  useEffect(() => {
    if (keyboardOpen || disabled) {
      moveFocus.current = false;
      setOpen(false);
    }
  }, [keyboardOpen, disabled]);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    (expanded ? closeButton : openButton).current?.focus({ preventScroll: true });
  }, [expanded]);

  const toggle = (next: boolean) => {
    moveFocus.current = true;
    setOpen(next);
  };

  if (keyboardOpen) return null;

  return createPortal(
    <>
      <div aria-hidden="true" className="arc-mobile-dock-scrim arc-note-dock-scrim fixed inset-x-0 bottom-0 z-50 md:hidden" />
      <div
        className="arc-note-dock-trigger fixed left-4 z-[60] md:hidden"
        onKeyDown={event => {
          if (expanded && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            toggle(false);
          }
        }}
      >
        {!expanded && <button
          ref={openButton}
          type="button"
          disabled={disabled}
          aria-label="Open note navigation"
          aria-expanded={false}
          aria-controls={navId}
          className={dockButton}
          onClick={() => toggle(true)}
        >
          <ChevronUp aria-hidden="true" className="h-4 w-4" />
        </button>}
        <div id={navId} hidden={!expanded}>
          {expanded && <div className="flex flex-col items-center gap-1 animate-in fade-in duration-150 motion-reduce:animate-none">
            <button
              ref={closeButton}
              type="button"
              aria-label="Close note navigation"
              aria-expanded={true}
              aria-controls={navId}
              className="grid h-8 w-8 place-items-center rounded-full border border-border/30 bg-background/75 text-foreground shadow-sm backdrop-blur-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => toggle(false)}
            >
              <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
            <nav aria-label="Note navigation" className="flex gap-2.5">
              {appNavigationItems.map(({ path, icon: Icon, label }) => (
                <button
                  key={path}
                  type="button"
                  title={label}
                  aria-label={label}
                  onClick={() => { setOpen(false); onNavigate(path); }}
                  className={dockButton}
                >
                  <Icon aria-hidden="true" className="h-5 w-5" />
                </button>
              ))}
            </nav>
          </div>}
        </div>
      </div>
    </>,
    document.body
  );
}
