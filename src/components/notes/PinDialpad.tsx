import { useEffect } from 'react';
import { Check, Delete } from 'lucide-react';

export function PinDialpad({ value, onChange, onConfirm, disabled, confirmLabel }: { value: string; onChange: (value: string) => void; onConfirm: () => void; disabled?: boolean; confirmLabel: string }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (disabled || e.metaKey || e.ctrlKey || e.altKey || (e.target instanceof HTMLElement && e.target.matches('input,textarea,[contenteditable]'))) return;
      if (/^\d$/.test(e.key)) { e.preventDefault(); onChange((value + e.key).slice(0, 12)); }
      if (e.key === 'Backspace') { e.preventDefault(); onChange(value.slice(0, -1)); }
      if (e.key === 'Enter' && value.length >= 6) { e.preventDefault(); onConfirm(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [value, onChange, onConfirm, disabled]);
  return <div className="w-full max-w-[280px] mx-auto space-y-4">
    <div aria-label="PIN digits" aria-live="polite" className="h-14 flex justify-center items-center gap-1.5 rounded-2xl bg-muted text-foreground border border-border text-2xl font-medium tracking-widest tabular-nums">
      {value || <span className="text-muted-foreground text-lg tracking-[.4em]">○ ○ ○ ○ ○ ○</span>}
    </div>
    <div className="grid grid-cols-3 gap-3">
      {['1','2','3','4','5','6','7','8','9'].map(digit => <button key={digit} type="button" aria-label={`Digit ${digit}`} disabled={disabled || value.length >= 12} onClick={() => onChange(value + digit)} className="h-14 rounded-2xl bg-secondary text-secondary-foreground text-2xl font-medium active:scale-95 transition-transform disabled:opacity-40">{digit}</button>)}
      <button type="button" aria-label="Erase digit" disabled={disabled} onClick={() => onChange(value.slice(0, -1))} className="h-14 rounded-2xl flex items-center justify-center text-muted-foreground active:bg-muted"><Delete className="h-6 w-6" /></button>
      <button type="button" aria-label="Digit 0" disabled={disabled || value.length >= 12} onClick={() => onChange(value + '0')} className="h-14 rounded-2xl bg-secondary text-secondary-foreground text-2xl font-medium active:scale-95">0</button>
      <button type="button" aria-label={confirmLabel} disabled={disabled || value.length < 6} onClick={onConfirm} className="h-14 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center active:scale-95 disabled:opacity-30 transition-transform"><Check className="h-8 w-8" /></button>
    </div>
    <p className="text-xs text-muted-foreground text-center">6–12 digits · tap the check when ready</p>
  </div>;
}
