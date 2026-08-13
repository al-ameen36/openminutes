import { buildMinutesHtml, minutesFilename, type MinutesTemplateId } from './minutesTemplates';
import { buildMinutesDocxBlob } from './minutesDocx';
import type { MeetingMinutes } from '~/shared/types';

export type ExportFormatId = 'html' | 'docx';

export interface ExportInput {
  template: MinutesTemplateId;
  minutes: MeetingMinutes;
  speakerNames: Record<string, string>;
}

export interface ExportFormat {
  id: ExportFormatId;
  label: string;
  extension: string;
  mime: string;
  build: (input: ExportInput) => Promise<Blob>;
}

export const EXPORT_FORMATS: ExportFormat[] = [
  {
    id: 'html',
    label: 'HTML',
    extension: 'html',
    mime: 'text/html;charset=utf-8',
    build: async ({ template, minutes, speakerNames }) =>
      new Blob([buildMinutesHtml({ template, minutes, speakerNames })], {
        type: 'text/html;charset=utf-8',
      }),
  },
  {
    id: 'docx',
    label: 'Word (.docx)',
    extension: 'docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    build: (input) => buildMinutesDocxBlob(input),
  },
];

const extensionFor = (format: ExportFormatId): string =>
  EXPORT_FORMATS.find((f) => f.id === format)?.extension ?? 'html';

/** Filename for a given export format, e.g. `team-sync.docx`. */
export function minutesExportName(minutes: MeetingMinutes, format: ExportFormatId): string {
  const base = minutesFilename(minutes).replace(/\.html$/, '');
  return `${base}.${extensionFor(format)}`;
}
