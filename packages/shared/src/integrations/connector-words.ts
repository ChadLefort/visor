const KEPT = 'Visor keeps it in its database and never shows it again.';

/** What Settings says about each connector, by its route, and about its fields, by the key each is saved under. */
export const CONNECTOR_WORDS = {
  beszel: {
    about:
      "Visor reads your servers' systems, stats and containers from Beszel every minute for {servers}, the wall frame and Needs you. The token stays on Visor's server.",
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
  immich: {
    about:
      'A wall frame paired with Visor shows photos from an Immich album. Choose the album in Settings, Frame.',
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
