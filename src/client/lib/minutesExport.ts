import { minutesFilename } from './minutesTemplates';
import type { MeetingMinutes } from '~/shared/types';

export type ExportFormatId = 'html' | 'docx';

const extensionFor: Record<ExportFormatId, string> = { html: 'html', docx: 'docx' };

export function minutesExportName(minutes: MeetingMinutes, format: ExportFormatId): string {
  return `${minutesFilename(minutes)}.${extensionFor[format]}`;
}
