import { hostnameOf } from '../sharing/network-names';
import type { PairingSide, PairingView } from './link';

export const PAIRING_POLL_MS = { going: 1500, idle: 5000 } as const;

const ASKER = {
  code: 'Check that {name} shows this code, then press Codes match here and Approve there:',
  accept: 'Codes match',
  dismiss: 'Cancel',
} as const;

const ASKED = { accept: 'Approve', dismiss: 'Deny' } as const;

export const PAIRING_WORDS = {
  title: 'Link a Visor',
  asking: 'Asking {name}…',
  asked: {
    confirm: {
      title: 'Link {name}?',
      body: 'Linked Visors share your profile and preferences, and this instance keeps leading.',
    },
    waiting: { title: 'Link {name}?', body: 'Waiting for {name} to approve and join…' },
    linked: {
      title: '{name} is linked',
      body: 'It shares your profile and preferences now. Notifications still come to this instance, which leads.',
    },
    ...ASKER,
  },
  askedToJoin: {
    confirm: {
      title: 'Join {name}?',
      body: "This instance joins the group {name} is in. The Visors in it can run commands on this computer and sign in as you, and the group's password replaces yours. You share your profile and preferences, and notifications go to the group's leader.",
    },
    waiting: {
      title: 'Join {name}?',
      body: 'Waiting for {name} to approve, then joining its group…',
    },
    linked: {
      title: 'Linked with {name}',
      body: 'This instance shares your profile and preferences with the group now.',
    },
    ...ASKER,
  },
  incoming: {
    confirm: {
      title: '{name} wants to link',
      body: '{name} will lead this instance. It and the Visors linked to it can run commands on this computer and sign in as you, and its password replaces yours. You share your profile and preferences, and notifications go to {name}.',
    },
    waiting: {
      title: 'Link with {name}?',
      body: 'Waiting for {name} to confirm the code, then joining its group…',
    },
    linked: {
      title: '{name} is linked',
      body: 'This instance shares your profile and preferences with the group now.',
    },
    code: "{name} at {host} wants to link. Approve only if {name} shows the same code, and only link a Visor that is yours. If you didn't start this, press Deny.",
    ...ASKED,
  },
  incomingToJoin: {
    confirm: {
      title: '{name} wants to join',
      body: "{name} joins this instance's group. It can then run commands on this computer and every other one in the group, and sign in as you. The group's password replaces its own.",
    },
    waiting: {
      title: 'Let {name} join?',
      body: 'Waiting for {name} to confirm the code and join…',
    },
    linked: {
      title: '{name} is linked',
      body: 'It shares your profile and preferences with the group now.',
    },
    code: "{name} at {host} wants to join. Approve only if {name} shows the same code, and only link a Visor that is yours. If you didn't start this, press Deny.",
    ...ASKED,
  },
} as const;

export const pairingWords = ({ toJoin }: Pick<PairingSide, 'toJoin'>, asked: boolean) =>
  PAIRING_WORDS[`${asked ? 'asked' : 'incoming'}${toJoin ? 'ToJoin' : ''}`];

type Shown = Pick<PairingSide, 'name' | 'url' | 'state' | 'toJoin'>;

export const pairingMessage = (side: Shown, asked: boolean) => {
  const { name, url, state } = side;
  const words = pairingWords(side, asked);
  const { title, body } = words[state === 'failed' ? 'confirm' : state];

  const filled = (text: string) =>
    text.replaceAll(/\{(name|host)\}/g, (_, key) => (key === 'name' ? name : hostnameOf(url)));

  return { title: filled(title), body: filled(body), code: filled(words.code) };
};

export const pairingFinished = ({ state }: Pick<PairingSide, 'state'>) =>
  state === 'linked' || state === 'failed';

export const pairingPollMs = (view?: PairingView) =>
  [view?.outgoing, ...(view?.incoming ?? [])].some((side) => side && !pairingFinished(side))
    ? PAIRING_POLL_MS.going
    : PAIRING_POLL_MS.idle;
