import type { MeetingMinutes } from '~/shared/types';

export type MinutesTemplateId = 'compact' | 'formal';

export const MINUTES_TEMPLATES: {
  id: MinutesTemplateId;
  label: string;
  description: string;
}[] = [
  {
    id: 'compact',
    label: 'Compact minutes',
    description: 'The current summary-style layout, ready to print.',
  },
  {
    id: 'formal',
    label: 'Formal site meeting',
    description: 'An agenda-style document with numbered sections and an attendance table.',
  },
];

/** "Team Sync" -> "team-sync" */
export function minutesFilename(minutes: MeetingMinutes): string {
  const slug = minutes.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'minutes';
}
