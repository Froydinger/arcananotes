import { House, Lightbulb, Settings } from 'lucide-react';

export const appNavigationItems = [
  { path: '/home', icon: House, label: 'Notes' },
  { path: '/prompts', icon: Lightbulb, label: 'Ideas' },
  { path: '/settings', icon: Settings, label: 'Settings' },
] as const;

export type AppNavigationPath = typeof appNavigationItems[number]['path'];
