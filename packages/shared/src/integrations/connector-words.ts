const KEPT = 'Visor keeps it in its database and never shows it again.';

export const CONNECTOR_PLACES = {
  chats: 'Chats',
  crons: 'Crons',
  heartbeat: 'Heartbeat',
  calendar: 'Calendar',
  home: 'Home',
  servers: 'Servers',
  frame: 'Frame',
} as const;

export const CONNECTOR_WORDS = {
  beszel: {
    name: 'Beszel',
    pitch: "Your servers' systems, stats and containers",
    uses: ['servers', 'home', 'frame'],
    about:
      "Visor reads your servers' systems, stats and containers from Beszel every minute, and Needs you says when one is down or full. The token stays on Visor's server.",
    fields: {
      url: {
        title: 'Address',
        prompt: 'https://beszel.example.com',
        note: 'Where Beszel opens in your browser.',
      },
      token: {
        title: 'API token',
        note: "Make one in Beszel's PocketBase admin, at /_/ on the hub: open Users, a read-only user who can see every system you want here, and choose Impersonate with a long duration. It stops working when it expires or the user's password changes.",
      },
    },
  },
  discord: {
    name: 'Discord',
    pitch: 'DM Visor, and let crons and the heartbeat reach you',
    uses: ['chats', 'crons', 'heartbeat'],
    about:
      "DM Visor, or mention it in a server channel to start a thread. It answers only you, the bot's owner on Discord. Each DM or thread is a chat you can open here too, and /new in a DM starts a fresh one.",
    fields: {
      token: {
        title: 'Bot token',
        note: `From the Bot tab in the Discord developer portal. ${KEPT}`,
      },
      homeChannel: {
        title: 'Home channel (optional)',
        note: 'Where crons post their replies. Right-click a channel or DM and choose Copy Channel ID.',
      },
    },
  },
  google: {
    name: 'Google',
    pitch: 'Email, a calendar and Drive of its own',
    uses: ['chats', 'crons'],
    about:
      "The agent's own Google account: Visor reads and sends its email, keeps its calendar and works in its Drive, in chats without a project.",
    fields: {
      credentials: {
        title: 'Login',
        prompt: '{"type": "authorized_user", …}',
        note: `On any computer with gws, sign in as the agent with \`gws auth login -s gmail,calendar,drive\`, then paste what \`gws auth export --unmasked\` prints. ${KEPT}`,
      },
    },
  },
  'home-assistant': {
    name: 'Home Assistant',
    pitch: 'See and control your home, and talk to Visor out loud',
    uses: ['chats', 'crons', 'calendar', 'home', 'frame'],
    about:
      'Visor can see and control your home in chats without a project, on Discord and in crons.',
    fields: {
      url: {
        title: 'Address',
        prompt: 'http://homeassistant.local:8123',
        note: 'Where Home Assistant opens in your browser.',
      },
      token: {
        title: 'Access token',
        note: `Make a long-lived access token at the bottom of the Security tab of your Home Assistant profile. ${KEPT}`,
      },
    },
  },
  homepage: {
    name: 'Homepage',
    pitch: "Puts Visor's work on your own dashboard",
    uses: [],
    about:
      "Shows what Visor is working on, what needs you and today's chats on your Homepage dashboard, through a `customapi` widget that reads `/api/homepage/status`.",
    fields: {},
  },
  immich: {
    name: 'Immich',
    pitch: 'Your photos on the wall frame while nobody uses it',
    uses: ['frame'],
    about: 'The wall frame shows an Immich album or your recent photos while nobody uses it.',
    fields: {
      url: {
        title: 'Address',
        prompt: 'http://immich.local:2283',
        note: 'Where Immich opens in your browser.',
      },
      key: {
        title: 'API key',
        note: `Make one in Immich under Account settings, API keys, with the album.read, asset.read and asset.view permissions, and face.read so cropped photos keep the people in them. ${KEPT}`,
      },
    },
  },
  vault: {
    name: 'Vaultwarden',
    pitch: 'Logins of its own, to sign in to sites',
    uses: ['chats', 'crons'],
    about:
      "Visor signs in to sites with the agent's own Vaultwarden account in chats without a project. It fills passwords into the page without ever seeing them, and saves new logins it makes.",
    fields: {
      url: {
        title: 'Address',
        prompt: 'https://vault.example.com',
        note: 'Where the Vaultwarden web vault opens.',
      },
      clientId: {
        title: 'Client ID',
        prompt: 'user.…',
        note: "From the agent account's Account settings, Security, Keys, View API key.",
      },
      clientSecret: {
        title: 'Client secret',
        note: `Shown beside the client ID. ${KEPT}`,
      },
      password: {
        title: 'Master password',
        note: "The agent account's, so Visor can unlock the vault on its own, in crons and on Discord too.",
      },
      collection: {
        title: 'Shared collection',
        prompt: 'Optional',
        note: 'The collection you share with the agent. Logins it makes go there, so you see them too.',
      },
    },
  },
} as const;

export type ConnectorId = keyof typeof CONNECTOR_WORDS;

export const BOT_CONNECTORS = [
  { title: 'Talk to Visor', connectors: ['discord', 'home-assistant'] },
  { title: "Visor's own accounts", connectors: ['google', 'vault'] },
] as const satisfies readonly { title: string; connectors: readonly ConnectorId[] }[];

export const NO_CONNECTORS = {
  note: 'Nothing connected yet. Connect Discord to message Visor from anywhere, or Google to give it its own email and calendar.',
  action: 'Add a connector',
};

export const HOME_LAB_CONNECTORS = ['beszel', 'homepage'] as const satisfies readonly ConnectorId[];
