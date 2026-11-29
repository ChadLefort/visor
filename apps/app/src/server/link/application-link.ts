import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import { DEFAULT_WINDOW_LOOK, WindowLookSchema } from '@visor/shared/appearance/window-look';
import type { LinkMember } from '@visor/shared/link';
import { parseRequest } from '@visor/shared/responses';

import { readWindowLook, writeWindowLook } from '~/desktop/window-look';
import { parseAppearanceInput } from '~/server/appearance/appearance';
import {
  parseKeybindingsInput,
  readKeybindings,
  readVim,
  saveKeybindings,
  saveVim,
} from '~/server/keybindings/keybindings';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { SettingsRepository } from '~/server/settings/repository';
import type { SharingService } from '~/server/sharing/service';

import type { Field } from './config';
import { createLinkService, type LinkService } from './service';
import type { FieldStore, LinkOptions } from './trade';

/** The owner's name, photo and password, and the sign-ins other linked instances ask for. */
export type LinkedProfile = {
  fields: Partial<Record<Field, FieldStore>>;
  issueClaim: () => string;
};

type ApplicationLinkInput = FeatureContext &
  Pick<
    LinkOptions,
    | 'row'
    | 'backendRestart'
    | 'nowItems'
    | 'heardNow'
    | 'frameChat'
    | 'records'
    | 'authority'
    | 'holdAuthority'
    | 'host'
    | 'about'
  > & {
    folder: string;
    settings: SettingsRepository;
    profile?: LinkedProfile;
    onLinked?: (linked: boolean) => void;
  };

// Undefined while a value is still the default, so a default nobody chose never wins over one set.
const unlessDefault = <T>(value: T, fallback: T) =>
  Bun.deepEquals(value, fallback) ? undefined : value;

const appFields = (input: ApplicationLinkInput): Partial<Record<Field, FieldStore>> => {
  const docs = { harness: input.harness, root: input.root, context: input.context };

  return {
    keybindings: {
      read: async () => unlessDefault(await readKeybindings(docs), {}),
      write: async (value) => {
        await saveKeybindings(docs, parseKeybindingsInput({ bindings: value ?? {} }));
      },
    },
    vim: {
      read: async () => ((await readVim(docs)) ? true : undefined),
      write: async (value) => {
        await saveVim(docs, { enabled: value === true });
      },
    },
    appearance: {
      read: async () => unlessDefault(await input.settings.appearance.read(), DEFAULT_APPEARANCE),
      write: async (value) => {
        const appearance = parseAppearanceInput(value ?? DEFAULT_APPEARANCE);

        await input.settings.appearance.update(() => appearance);
      },
    },
    showThinking: {
      read: async () => ((await input.settings.read()).settings.showThinking ? true : undefined),
      write: async (value) => {
        const saved = await input.settings.read();

        await input.settings.update({
          revision: saved.revision,
          settings: { ...saved.settings, showThinking: value === true || undefined },
        });
      },
    },
    // The Mac app reads it when its window opens.
    windowLook: {
      read: async () => unlessDefault(await readWindowLook(input.folder), DEFAULT_WINDOW_LOOK),
      write: async (value) => {
        await writeWindowLook(
          input.folder,
          parseRequest(
            WindowLookSchema,
            value ?? DEFAULT_WINDOW_LOOK,
            'A linked window look has to be one there is.',
          ),
        );
      },
    },
  };
};

// The others go in the instance list, which the switcher, the page's framing and the Mac app read.
const instanceList =
  (settings: ApplicationLinkInput['settings']) => async (members: LinkMember[]) => {
    const saved = await settings.read();

    if (Bun.deepEquals(saved.settings.instances ?? [], members)) return;

    await settings.update({
      revision: saved.revision,
      settings: { ...saved.settings, instances: members },
    });
  };

type Identity = {
  instanceName?: string | undefined;
  instanceColor?: LinkMember['color'];
  instanceIcon?: LinkMember['icon'];
};

/** How this instance introduces itself to another: its name, or Visor without one, and its badge. */
export const linkIdentity = (settings: Identity) => ({
  name: settings.instanceName ?? 'Visor',
  ...(settings.instanceColor ? { color: settings.instanceColor } : {}),
  ...(settings.instanceIcon ? { icon: settings.instanceIcon } : {}),
});

/**
 * What sharing reads from the link: whether this instance is linked, the members' addresses, the
 * address the group knows it by, and the group's authority to take a certificate from.
 */
export const linkForSharing = (
  link: Pick<LinkService, 'view' | 'groupAuthority' | 'askCertificate' | 'memberHost' | 'trade'>,
) => ({
  linked: () => link.view().linked,
  members: () => {
    const view = link.view();

    return view.linked ? view.members.map((member) => member.url) : [];
  },
  linkedAddress: () => {
    const view = link.view();

    return view.linked ? view.self : undefined;
  },
  groupAuthority: () => link.groupAuthority(),
  memberHost: (url: string) => link.memberHost(url),
  ask: (holder: string, body: unknown) => link.askCertificate(holder, body),
  tellGroup: () => link.trade(),
});

/**
 * This instance as linking with a code names it: the address others reach it at, which is the one
 * its group knows once it's linked, and the authority behind its certificate. None while it shares
 * with the owner's own certificate files or not at all.
 */
export const pairingSelf =
  (link: Pick<LinkService, 'view'>, sharing: Pick<SharingService, 'view' | 'issuingAuthority'>) =>
  async () => {
    const [view, ca] = await Promise.all([sharing.view(), sharing.issuingAuthority()]);
    const linked = link.view();
    const url = linked.linked ? linked.self : view.url;

    return url && ca && view.certificate === 'visor' ? { url, ca } : undefined;
  };

/** This instance's side of linking: what it shares, and where that lives here. */
export const createApplicationLink = (input: ApplicationLinkInput) => {
  const {
    row,
    backendRestart,
    nowItems,
    heardNow,
    frameChat,
    records,
    authority,
    holdAuthority,
    host,
    about,
  } = input;

  const announce = (others: LinkMember[]) => input.onLinked?.(others.length > 0);

  const link = createLinkService({
    row,
    backendRestart,
    nowItems,
    heardNow,
    frameChat,
    records,
    authority,
    holdAuthority,
    host,
    about,
    fields: { ...appFields(input), ...input.profile?.fields },
    own: async () => linkIdentity((await input.settings.read()).settings),
    // Every change to the group's members comes through here, leaving included.
    setInstances: async (members) => {
      announce(members);
      await instanceList(input.settings)(members);
    },
    issueClaim: input.profile?.issueClaim,
  });

  return {
    ...link,
    start: async () => {
      const started = await link.start();
      const view = link.view();

      announce(view.linked ? view.members.filter((member) => member.url !== view.self) : []);

      return started;
    },
  };
};
