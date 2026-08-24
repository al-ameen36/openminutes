import { createFileRoute } from '@tanstack/react-router';
import { RecordPage } from '~/client/components/record/RecordPage';

export const Route = createFileRoute('/record')({
  component: RecordPage,
});
