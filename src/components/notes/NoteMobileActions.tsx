import type { LucideIcon } from 'lucide-react';
import { Ellipsis } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { noteButtonClass } from './noteChrome';

export interface NoteMobileAction {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  destructive?: boolean;
}

export function NoteMobileActions({ actions, disabled }: { actions: NoteMobileAction[]; disabled?: boolean }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className={noteButtonClass + ' md:hidden'} disabled={disabled} aria-label="Note actions">
          <Ellipsis aria-hidden="true" className="h-5 w-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label="Note actions">
        {actions.map(({ label, icon: Icon, onSelect, destructive }) => (
          <DropdownMenuItem key={label} onSelect={onSelect} className={destructive ? 'text-destructive focus:text-destructive' : undefined}>
            <Icon aria-hidden="true" className="mr-3 h-[18px] w-[18px]" />
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
