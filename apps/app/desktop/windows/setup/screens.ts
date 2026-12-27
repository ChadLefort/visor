import { MASCOT_VIEW_BOX } from '@visor/brand/mascot';
import { mascotPaths } from '@visor/brand/svg';

import type { LaunchColors } from '~/desktop/launch-colors-schema';
import { splash } from '~/desktop/launch-page';

import type { ConnectStep } from '../wsl/connect';
import type { Distro } from '../wsl/distros';
import type { SetupAction } from './actions';
import { PROBLEMS } from './problems';
import type { ProblemCode } from './problems';

type SetupStep = { kind: 'distro' } | ConnectStep;

type NetworkStep = 'firewall' | 'avahi' | 'wsl' | 'port';

export type UserError = { field: 'name' | 'password' | 'again'; message: string };

export type SetupView =
  | { kind: 'opening' }
  | { kind: 'needs-wsl'; busy?: boolean; error?: string }
  | { kind: 'restart'; opensItself: boolean; error?: string }
  | { kind: 'install-ubuntu' }
  | { kind: 'choose'; distros: readonly Distro[]; selected?: string; upgrading?: string }
  | { kind: 'virtualization' }
  | {
      kind: 'make-user';
      distro: string;
      name: string;
      otherDistros: boolean;
      busy?: boolean;
      error?: UserError;
    }
  | { kind: 'setting-up'; distro: string; step: SetupStep; update?: boolean; cancelling?: boolean }
  | { kind: 'another-visor'; address: string; busy?: boolean; error?: string }
  | {
      kind: 'network';
      distro: string;
      restartsWsl: boolean;
      doing?: NetworkStep;
      error?: string;
    }
  | {
      kind: 'problem';
      code: ProblemCode;
      distro: string;
      detail?: string;
      otherDistros: boolean;
      busy?: boolean;
    };

export type ViewOf<Kind extends SetupView['kind']> = Extract<SetupView, { kind: Kind }>;

const escape = (text: string) => Bun.escapeHTML(text);

const icon = (paths: string, size = 18) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

const ARROW = icon('<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>', 16);
const CHECK = icon('<path d="M20 6 9 17l-5-5"/>');
const SPINNER = `<span class="spinner">${icon('<path d="M21 12a9 9 0 1 1-6.2-8.56"/>')}</span>`;

const EXTERNAL = icon(
  '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  16,
);

const WARNING = icon(
  '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
);

type ButtonOptions = {
  look?: 'primary' | 'quiet' | 'plain';
  after?: string;
  distro?: string;
  disabled?: boolean;
};

const EYE = `<svg class="mascot" aria-hidden="true" viewBox="${MASCOT_VIEW_BOX}">${mascotPaths()}</svg>`;

const button = (
  action: SetupAction['action'],
  label: string,
  { look = 'plain', after = '', distro, disabled = false }: ButtonOptions = {},
) => {
  const target = distro === undefined ? '' : ` data-distro="${escape(distro)}"`;

  return `<button type="button" class="${look}" ${disabled ? 'disabled' : `data-action="${action}"${target}`}>${label}${after}</button>`;
};

const primary = (action: SetupAction['action'], label: string, after = '') =>
  button(action, label, { look: 'primary', after });

const busyButton = (label: string) =>
  `<button type="button" class="primary" disabled>${SPINNER}${label}</button>`;

const submit = (label: string, disabled = false) =>
  `<button class="primary"${disabled ? ' disabled' : ''}>${label}${ARROW}</button>`;

const anotherVisor = (disabled = false) =>
  button('another-visor', 'Use another Visor', { look: 'quiet', disabled });

const elsewhere = ({ otherDistros, busy }: { otherDistros: boolean; busy?: boolean }) =>
  otherDistros
    ? button('choose-distro', 'Choose another distro', { look: 'quiet', disabled: busy })
    : anotherVisor(busy);

const errorLine = (error: string | undefined) =>
  error ? `<p class="error" id="error" role="alert">${escape(error)}</p>` : '';

const row = (mark: string, title: string, { note = '', end = '', state = '' } = {}) =>
  `<div class="row ${state}"><span class="mark">${mark}</span><span class="words"><strong>${title}</strong>${note && `<small>${note}</small>`}</span>${end}</div>`;

type Card = { heading: string; lead: string; body?: string; left?: string; right: string };

const card = ({ heading, lead, body = '', left = '', right }: Card) =>
  `<div class="body"><header>${EYE}<h1 tabindex="-1">${escape(heading)}</h1><p>${lead}</p></header>${body}</div><footer>${left}<span class="gap"></span>${right}</footer>`;

const screen = (content: Card) => `<main class="card">${card(content)}</main>`;

const formScreen = (action: SetupAction['action'], content: Card) =>
  `<main class="card"><form data-action="${action}" novalidate>${card(content)}</form></main>`;

const needsWsl = ({ busy, error }: ViewOf<'needs-wsl'>) =>
  screen({
    heading: 'Visor needs WSL',
    lead: 'Visor runs your agents in Linux, inside Windows. WSL is Microsoft&#39;s way to do that, and Windows can install it for you.',
    body: `<ol class="numbered"><li>Windows asks for your permission.</li><li>It turns on WSL and installs Ubuntu.</li><li>You restart your PC, and Visor opens again to finish.</li></ol><p class="note">This runs Microsoft&#39;s own command, <code>wsl --install</code></p>${errorLine(error)}`,
    left: anotherVisor(busy),
    right: busy ? busyButton('Installing WSL') : primary('install-wsl', 'Install WSL', ARROW),
  });

const restart = ({ opensItself, error }: ViewOf<'restart'>) =>
  screen({
    heading: 'Restart to finish',
    lead: `Windows has to restart before Ubuntu can start. ${opensItself ? 'Visor opens by itself when you sign back in.' : 'Open Visor again when you sign back in.'}`,
    body: `${row(CHECK, 'WSL installed')}<p class="muted">Save your work in other apps first.</p>${errorLine(error)}`,
    right: `${button('restart-later', 'Later', { look: 'quiet' })}${primary('restart-now', 'Restart now')}`,
  });

const installUbuntu = () =>
  screen({
    heading: 'Install Ubuntu',
    lead: 'WSL is on, but it has no distro yet. Visor can install Ubuntu, and your agents will run there.',
    left: anotherVisor(),
    right: primary('install-ubuntu', 'Install Ubuntu', ARROW),
  });

const distroRow = ({ name, isDefault, wsl }: Distro, view: ViewOf<'choose'>, picked?: string) => {
  if (wsl === 2) {
    const checked = name === picked ? ' checked' : '';

    return `<label class="row"><input type="radio" name="distro" value="${escape(name)}"${checked}><span class="words"><strong>${escape(name)}</strong><small>${isDefault ? 'Your default' : 'WSL 2'}</small></span></label>`;
  }

  const upgrading = view.upgrading === name;

  const upgrade = upgrading
    ? `<button type="button" class="plain" disabled>${SPINNER}Upgrading</button>`
    : button('upgrade', 'Upgrade', { distro: name, disabled: view.upgrading !== undefined });

  return row('<span class="ring"></span>', escape(name), {
    note: '<span class="warning">On WSL 1. Visor needs WSL 2.</span>',
    end: upgrade,
  });
};

const choose = (view: ViewOf<'choose'>) => {
  const usable = view.distros.filter(({ wsl }) => wsl === 2);

  const picked =
    usable.find(({ name }) => name === view.selected) ??
    usable.find(({ isDefault }) => isDefault) ??
    usable[0];

  return formScreen('choose', {
    heading: 'Where should Visor run?',
    lead: 'Pick a WSL distro. Your agents, terminals and projects will be in it.',
    body: `<div class="rows" role="radiogroup" aria-label="WSL distro">${view.distros.map((distro) => distroRow(distro, view, picked?.name)).join('')}</div>`,
    left: anotherVisor(view.upgrading !== undefined),
    right: submit('Continue', !picked || view.upgrading !== undefined),
  });
};

const virtualization = () =>
  screen({
    heading: 'Turn on virtualization',
    lead: 'WSL needs a setting that is off on this PC. It&#39;s in the menu your PC shows before Windows starts, so Visor can&#39;t change it for you.',
    body: row(`<span class="warning">${WARNING}</span>`, 'Virtualization is off', {
      note: 'Microsoft&#39;s guide shows where to find it on your PC.',
      end: button('open-guide', 'Open guide', { after: EXTERNAL }),
    }),
    left: anotherVisor(),
    right: primary('check-again', 'Check again'),
  });

type Field = { name: string; label: string; value?: string; type?: string; error?: string };

const field = ({ name, label, value = '', type = 'text', error }: Field) =>
  `<label class="field"><span>${label}</span><input name="${name}" type="${type}" value="${escape(value)}" autocomplete="off" autocapitalize="off" spellcheck="false"${error === name ? ' aria-invalid="true" aria-describedby="error"' : ''}></label>`;

const makeUser = (view: ViewOf<'make-user'>) => {
  const { distro, name, busy, error } = view;

  return formScreen('make-user', {
    heading: 'Pick a Linux user name and password',
    lead: `${escape(distro)} needs its own. Linux asks for this password when you install something, and it doesn&#39;t have to match your Windows one. The next time ${escape(distro)} starts, its terminals open as this user.`,
    body: `<div class="fields">${field({ name: 'name', label: 'User name', value: name, error: error?.field })}${field({ name: 'password', label: 'Password', type: 'password', error: error?.field })}${field({ name: 'again', label: 'Password again', type: 'password', error: error?.field })}</div>${errorLine(error?.message)}`,
    left: elsewhere(view),
    right: busy ? busyButton('Making the user') : submit('Continue'),
  });
};

type StepWords = {
  kind: string;
  todo?: string;
  doing: string;
  done?: string;
  note?: string;
  end?: string;
};

const stepRows = (steps: readonly StepWords[], current: string) => {
  const at = steps.findIndex(({ kind }) => kind === current);

  const rows = steps.map(({ todo = '', doing, done = '', note, end }, place) => {
    if (place > at) return row('<span class="ring"></span>', todo, { state: 'todo' });

    return place < at ? row(CHECK, done) : row(SPINNER, doing, { state: 'now', note, end });
  });

  return `<div class="rows">${rows.join('')}</div>`;
};

const setupSteps = (distro: string): StepWords[] => [
  { kind: 'distro', doing: 'Installing Ubuntu', done: `${escape(distro)} is ready` },
  {
    kind: 'installing',
    todo: 'Install Visor',
    doing: 'Installing Visor',
    done: 'Visor is installed',
    end: '<span id="progress"></span>',
  },
  { kind: 'starting', todo: 'Start Visor', doing: 'Starting Visor' },
];

const networkSteps = (restartsWsl: boolean): StepWords[] => [
  {
    kind: 'firewall',
    doing: 'Waiting for your permission',
    done: 'Windows lets your home network in',
  },
  {
    kind: 'avahi',
    todo: 'Install Avahi',
    doing: 'Installing Avahi',
    done: 'Avahi is installed',
  },
  ...(restartsWsl
    ? [{ kind: 'wsl', todo: 'Restart WSL', doing: 'Restarting WSL', done: 'WSL restarted' }]
    : []),
  {
    kind: 'port',
    todo: 'Open Visor again',
    doing: 'Opening Visor again',
    note: 'Windows lets go of the port Visor uses within two minutes. This happens only once.',
  },
];

const settingUp = (view: ViewOf<'setting-up'>) => {
  const { distro, cancelling } = view;

  return screen({
    ...(view.update
      ? {
          heading: `Updating Visor in ${distro}`,
          lead: 'Visor there moves to the version this app came with. Your chats, settings and projects stay as they are.',
        }
      : {
          heading: `Setting up Visor in ${distro}`,
          lead: 'This happens once. After it comes the usual setup: your theme, models and projects.',
        }),
    body: stepRows(setupSteps(distro), view.step.kind),
    right: button('cancel', cancelling ? 'Cancelling' : 'Cancel', {
      look: 'quiet',
      disabled: cancelling,
    }),
  });
};

const anotherVisorForm = ({ address, busy, error }: ViewOf<'another-visor'>) =>
  formScreen('connect', {
    heading: 'Use another Visor',
    lead: 'Type the address of a Visor running on another computer. It&#39;s in that Visor&#39;s Settings, Instances. Nothing gets installed on this PC.',
    body: `<div class="fields">${field({ name: 'address', label: 'Address', value: address, error: error && 'address' })}</div>${errorLine(error)}`,
    left: button('back', 'Back', { look: 'quiet', disabled: busy }),
    right: busy ? busyButton('Connecting') : submit('Connect'),
  });

const network = ({ distro, restartsWsl, doing, error }: ViewOf<'network'>) => {
  const heading = 'Connect Visor to your network';

  if (doing) {
    return screen({
      heading,
      lead: 'Your phone and other computers can reach Visor when this is done.',
      body: stepRows(networkSteps(restartsWsl), doing),
      right: button('cancel', 'Cancel', { look: 'quiet', disabled: doing !== 'avahi' }),
    });
  }

  const restarts = restartsWsl
    ? 'WSL restarts. That stops everything in it, also your agents and Docker Desktop.'
    : 'Visor restarts. That stops agents that are working.';

  return screen({
    heading,
    lead: 'Visor runs in WSL, where your phone and other computers can&#39;t reach it yet. This connects it.',
    body: `<ol class="numbered"><li>Windows asks if Windows PowerShell may make changes. Say yes, and your home network can reach Visor.</li><li>Visor installs Avahi in ${escape(distro)}, which announces its name.</li><li>${restarts}</li><li>Visor opens again, and conversations carry on where they left off.</li></ol><p class="note">This works on networks that are private in Windows Settings, Network &amp; internet.</p>${errorLine(error)}`,
    left: button('not-now', 'Not now', { look: 'quiet' }),
    right: primary('connect-network', restartsWsl ? 'Connect and restart WSL' : 'Connect'),
  });
};

const problem = (view: ViewOf<'problem'>) => {
  const { code, distro, detail, busy } = view;
  const { heading, advice, fix, retry = 'Try again' } = PROBLEMS[code](distro);
  const action = fix ?? { action: 'try-again', label: retry };

  return screen({
    heading,
    lead: escape(advice),
    body: detail ? `<pre class="note">${escape(detail)}</pre>` : '',
    left: elsewhere(view),
    right: busy ? busyButton(action.label) : primary(action.action, action.label),
  });
};

const opening = (colors: LaunchColors) =>
  `<main class="opening" style="background:${colors.background}"><h1 class="hidden" tabindex="-1">Opening Visor</h1>${splash(colors)}</main>`;

const statusOf = (view: SetupView) => {
  const [steps, current] =
    view.kind === 'setting-up'
      ? [setupSteps(view.distro), view.step.kind]
      : [networkSteps(true), view.kind === 'network' && view.doing];

  return steps.find(({ kind }) => kind === current)?.doing ?? '';
};

const progressOf = (view: SetupView) =>
  view.kind === 'setting-up' && view.step.kind === 'installing' && view.step.progress !== undefined
    ? `${Math.round(view.step.progress * 100)}%`
    : '';

const htmlOf = (view: SetupView, colors: LaunchColors) => {
  switch (view.kind) {
    case 'opening':
      return opening(colors);
    case 'needs-wsl':
      return needsWsl(view);
    case 'restart':
      return restart(view);
    case 'install-ubuntu':
      return installUbuntu();
    case 'choose':
      return choose(view);
    case 'virtualization':
      return virtualization();
    case 'make-user':
      return makeUser(view);
    case 'setting-up':
      return settingUp(view);
    case 'another-visor':
      return anotherVisorForm(view);
    case 'network':
      return network(view);
    case 'problem':
      return problem(view);
  }
};

export const setupScreen = (view: SetupView, colors: LaunchColors) => ({
  kind: view.kind,
  html: htmlOf(view, colors),
  status: statusOf(view),
  progress: progressOf(view),
});

export type SetupScreen = ReturnType<typeof setupScreen>;

const OFFERED = /data-action="([\w-]+)"/g;

export const offeredActions = (html: string) =>
  new Set([...html.matchAll(OFFERED)].map(([, action]) => action));
