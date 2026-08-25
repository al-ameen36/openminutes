import { createFileRoute } from '@tanstack/react-router';
import { WorkspacesPage } from '~/client/components/workspaces/WorkspacesPage';

export const Route = createFileRoute('/workspaces')({
  component: WorkspacesPage,
});
