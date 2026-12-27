const OFF = { state: 'off', text: 'Not set up' } as const;

const UNSET: Record<string, unknown> = {
  '/api/beszel': { tokenSet: false, connection: OFF, facts: [] },
  '/api/discord': { tokenSet: false, connection: OFF, facts: [] },
  '/api/google': { credentialsSet: false, connection: OFF, facts: [] },
  '/api/home-assistant': {
    fast: false,
    tokenSet: false,
    voiceKeySet: false,
    voicePe: { enabled: false, idle: 'off', brightness: 66 },
    connection: OFF,
    facts: [],
  },
  '/api/homepage': { keySet: false, connection: OFF },
  '/api/immich': { keySet: false, connection: OFF, facts: [] },
  '/api/vault': { secretSet: false, passwordSet: false, connection: OFF, facts: [] },
};

export const unsetConnector = (request: Request) => {
  const { pathname } = new URL(request.url);

  return request.method === 'GET' && pathname in UNSET ? Response.json(UNSET[pathname]) : undefined;
};
