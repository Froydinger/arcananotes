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

it('uses the Archie grin in both headers, the hero, both branded buttons and the footer', () => {
  const { container } = render(<LanderPage />);

  for (const nav of screen.getAllByRole('navigation')) {
    expect(nav.querySelector('.lucide-face-grinning')).toBeInTheDocument();
  }

  const heading = screen.getByRole('heading', { level: 1 });
  const heroMark = heading.previousElementSibling?.querySelector('.lucide-face-grinning');
  expect(heroMark).toBeInTheDocument();
  expect(heroMark?.closest('[aria-hidden="true"]')).not.toBeNull();

  expect(screen.getByRole('button', { name: /start writing.+it's free/i })
    .querySelector('.lucide-face-grinning')).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Get Started Free' })
    .some((button) => button.querySelector('.lucide-face-grinning'))).toBe(true);
  expect(screen.getByRole('contentinfo').querySelector('.lucide-face-grinning')).toBeInTheDocument();
  expect(container.querySelector('img[alt="Arc Notes"], img[src*="arc-notes-logo"]')).not.toBeInTheDocument();
});
