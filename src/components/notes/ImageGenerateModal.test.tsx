import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ImageGenerateModal } from './ImageGenerateModal';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

describe('image generation dialog dismissal', () => {
  it('renders exactly one accessible X and still closes on Escape', () => {
    const onClose = vi.fn();
    render(<ImageGenerateModal isOpen onClose={onClose} onImageGenerated={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Generate Image' });
    expect(within(dialog).getAllByRole('button', { name: /close/i })).toHaveLength(1);
    expect(dialog.querySelectorAll('svg.lucide-x')).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close image dialog' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('preserves the shared close button for other dialogs', () => {
    render(<Dialog open><DialogContent><DialogTitle>Other dialog</DialogTitle><DialogDescription>Unchanged default</DialogDescription></DialogContent></Dialog>);
    const other = screen.getByRole('dialog', { name: 'Other dialog' });
    expect(within(other).getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });
});
