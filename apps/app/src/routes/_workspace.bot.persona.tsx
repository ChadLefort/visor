import { createFileRoute } from '@tanstack/react-router';

import { PersonaPanel } from '~/web/bot/PersonaPanel';

export const Route = createFileRoute('/_workspace/bot/persona')({ component: PersonaPanel });
