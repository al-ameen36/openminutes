import { createFileRoute } from '@tanstack/react-router';
import { getAppConfig } from '~/server/appConfig';
import { RecordPage } from '~/client/components/record/RecordPage';

export const Route = createFileRoute('/record')({
  loader: () => getAppConfig(),
  component: RecordRoute,
});

function RecordRoute() {
  const { maxUploadBytes } = Route.useLoaderData();
  return <RecordPage maxUploadBytes={maxUploadBytes} />;
}
