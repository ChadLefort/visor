import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import { DEFAULT_WINDOW_LOOK, WindowLookSchema } from '@visor/shared/appearance/window-look';
import type { FrameChat } from '@visor/shared/frame';
import type { LinkedItems, LinkMember } from '@visor/shared/link';
import type { SharedNeeds } from '@visor/shared/needs-you-rows';
import { parseRequest } from '@visor/shared/responses';

import { readWindowLook, writeWindowLook } from '@/desktop/window-look';
import {
  parseAppearanceInput,
  readAppearance,
  saveAppearance,
} from '@/server/appearance/appearance';
import type { SecretRow } from '@/server/database/secret-rows';
import {
  parseKeybindingsInput,
  readKeybindings,
  readVim,
  saveKeybindings,
  saveVim,
} from '@/server/keybindings/keybindings';
import type { FeatureContext } from '@/server/runtime/feature-context';
import type { SettingsRepository } from '@/server/settings/repository';

import type { Field } from './config';
import { createLinkService } from './service';
import type { FieldStore } from './trade';

/** The owner's name, photo and password, and the sign-ins other linked instances ask for. */
export type LinkedProfile = {
  fields: Partial<Record<Field, FieldStore>>;
  issueClaim: () => string;
};

type ApplicationLinkInput = FeatureContext & {
  row: SecretRow;
  /** The profile folder, where the Mac app keeps its window's look. */
  folder: string;
  settings: SettingsRepository;
  profile?: LinkedProfile;
  backendRestart?: Parameters<typeof createLinkService>[0]['backendRestart'];
  /** What this instance has on now and its own Needs you rows, for the others' sidebars. */
  nowItems: () => Promise<LinkedItems & SharedNeeds>;
  /** A chat as this instance's wall frame would show it, for another instance's frame. */
  frameChat?: (key: string) => Promise<FrameChat | undefined>;
  /** The todos and calendar events the group can sync. */
  records?: Parameters<typeof createLinkService>[0]['records'];
  /** The certificate authority this instance's own certificate is from, when it's Visor's. */
  authority?: () => Promise<string | undefined>;
  /** This instance's own authority, made when first needed, for holding the group's. */
  holdAuthority?: () => Promise<string | undefined>;
  /** Which build this is and how it shares, for another instance checking on it. */
  about?: Parameters<typeof createLinkService>[0]['about'];
  /** Hears whether this instance is linked to another, as it starts and each time the group changes. */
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
      read: async () => unlessDefault(await readAppearance(docs), DEFAULT_APPEARANCE),
      write: async (value) => {
        await saveAppearance(docs, parseAppearanceInput(value ?? DEFAULT_APPEARANCE));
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

type LinkService = ReturnType<typeof createLinkService>;

/**
 * What sharing reads from the link: whether this instance is linked, the members' addresses, the
 * address the group knows it by, and the group's authority to take a certificate from.
 */
export const linkForSharing = (
  link: Pick<LinkService, 'view' | 'groupAuthority' | 'askCertificate'>,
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
  ask: (holder: string, body: unknown) => link.askCertificate(holder, body),
});

/** This instance's side of linking: what it shares, and where that lives here. */
export const createApplicationLink = (input: ApplicationLinkInput) => {
  const link = createLinkService({
    row: input.row,
    fields: { ...appFields(input), ...input.profile?.fields },
    own: async () => linkIdentity((await input.settings.read()).settings),
    // Every change to the group's members comes through here, leaving included.
    setInstances: async (members) => {
      input.onLinked?.(members.length > 0);
      await instanceList(input.settings)(members);
    },
    nowItems: input.nowItems,
    ...(input.authority ? { authority: input.authority } : {}),
    ...(input.holdAuthority ? { holdAuthority: input.holdAuthority } : {}),
    ...(input.about ? { about: input.about } : {}),
    ...(input.frameChat ? { frameChat: input.frameChat } : {}),
    records: input.records,
    backendRestart: input.backendRestart,
    ...(input.profile ? { issueClaim: input.profile.issueClaim } : {}),
  });

  return {
    ...link,
    start: async () => {
      await link.start();

      const view = link.view();

      input.onLinked?.(view.linked && view.members.some((member) => member.url !== view.self));
    },
    /** Whether a request carries a linked instance's key, checked before its body is read. */
    fromLinkedInstance: (headers: Headers) => link.sender(headers) !== undefined,
  };
};
