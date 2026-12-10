import { render, screen } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import LanderPage from './LanderPage';

vi.mock('@/components/auth/LoginDialog', () => ({ LoginDialog: () => null }));

it('introduces Archie and uses the grin in the landing page demo', () => {
  render(<LanderPage />);
  expect(screen.getByText('Meet Archie')).toBeInTheDocument();
  expect(screen.getByText(/The AI Helper of Arc Notes/)).toBeInTheDocument();
  expect(screen.getByText('Archie')).toBeInTheDocument();
  expect(document.querySelectorAll('.lucide-face-grinning').length).toBeGreaterThanOrEqual(2);
  expect(document.querySelector('img[alt="Arc AI"]')).not.toBeInTheDocument();
});
