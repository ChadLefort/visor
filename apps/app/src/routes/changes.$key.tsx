import { createFileRoute } from '@tanstack/react-router';

import { PhoneChanges } from '@/web/diff/PhoneChanges';
import { clientPage } from '@/web/router/client-page';

const ChangesRoute = () => {
  const { key } = Route.useParams();

  return <PhoneChanges key={key} ticketKey={key} />;
};

// A conversation's diff alone, which the iPhone app's Changes opens with `?phone=true`.
export const Route = createFileRoute('/changes/$key')({ ...clientPage, component: ChangesRoute });
