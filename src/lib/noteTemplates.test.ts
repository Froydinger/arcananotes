import { describe, expect, it } from 'vitest';
import { getNoteTemplate } from './noteTemplates';

describe('practical note suggestions', () => {
  it('offers a shopping checklist with uncompleted, fill-in-ready items', () => {
    const template = getNoteTemplate('shopping');
    expect(template?.content.match(/^- \[ \] .+: ______$/gm)).toHaveLength(5);
    expect(template?.content).toContain('Budget: ______');
  });
  it('offers an empty travel guide rather than a written travel article', () => {
    const content = getNoteTemplate('travel')!.content;
    for (const section of ['Trip details', 'Getting there', 'Where to stay', 'Daily itinerary', 'Packing']) {
      expect(content).toContain(`## ${section}\n`);
    }
    expect(content).toContain('Destination: ______');
    expect(content).toContain('Plans: ______');
  });
  it('does not substitute a random template for an unknown choice', () => {
    expect(getNoteTemplate('unknown')).toBeUndefined();
  });
});