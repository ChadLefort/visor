import { bootstrapOwner } from '~/server/auth/owner-store';
import { resolveDatabase } from '~/server/runtime/config';
import { defaultSettings } from '~/server/settings/settings';

const settings = defaultSettings();
const password = (await Bun.stdin.text()).trim();

await bootstrapOwner(
  { database: resolveDatabase(undefined), origin: settings.origin },
  { username: 'owner', name: 'Owner', email: 'owner@visor.invalid', password },
  settings,
);
