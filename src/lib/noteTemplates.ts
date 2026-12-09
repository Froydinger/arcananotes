export const NOTE_TEMPLATES = [
  {
    id: 'shopping', label: 'Shopping list', description: 'Groceries, quantities, and a budget.',
    content: '# Shopping list\n\nStore: ______\nBudget: ______\n\n- [ ] Produce: ______\n- [ ] Pantry: ______\n- [ ] Fridge & freezer: ______\n- [ ] Household: ______\n- [ ] Other: ______',
  },
  {
    id: 'travel', label: 'Travel guide', description: 'An empty trip planner, ready to fill out.',
    content: '# Travel guide\n\n## Trip details\nDestination: ______\nDates: ______\nBudget: ______\n\n## Getting there\nTransport: ______\nBooking details: ______\n\n## Where to stay\nPlace: ______\nAddress: ______\nCheck-in: ______\n\n## Daily itinerary\nDay / date: ______\nPlans: ______\n\n## Places to eat & visit\n______\n\n## Packing\n______\n\n## Useful contacts\n______',
  },
  {
    id: 'weekly', label: 'Weekly plan', description: 'Priorities, appointments, and reminders.',
    content: '# Weekly plan\n\nWeek of: ______\n\n## Top priorities\n1. ______\n2. ______\n3. ______\n\n## Monday\n______\n\n## Tuesday\n______\n\n## Wednesday\n______\n\n## Thursday\n______\n\n## Friday\n______\n\n## Weekend\n______\n\n## Reminders\n______',
  },
  {
    id: 'meeting', label: 'Meeting notes', description: 'Capture decisions and next steps.',
    content: '# Meeting notes\n\nDate: ______\nPeople: ______\n\n## Agenda\n______\n\n## Notes\n______\n\n## Decisions\n______\n\n## Next steps\nTask: ______\nOwner: ______\nDue: ______',
  },
] as const;

export function getNoteTemplate(id: string) {
  return NOTE_TEMPLATES.find(template => template.id === id);
}