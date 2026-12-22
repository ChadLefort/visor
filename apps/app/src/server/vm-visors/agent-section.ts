import { defineExtension, section } from '@earendil-works/pi-durable';
import { MANAGED_PORTS } from '@visor/shared/network';
import type { PortRange } from '@visor/shared/network';

const COPY =
  "The project here is a copy. Only commits can go back to the owner's own checkout, when they bring them back in Visor, so say so when you leave finished work uncommitted.";

const SHARED = "The project's files are the owner's own, shared with the VM.";

const REST =
  "Beside it you have their instructions, their subagents and what you know from earlier chats, and what you save with the `memory` tool goes back to them. Nothing else of theirs is here: no other files, apps, browser tabs, earlier chats or logins. Pushing, `gh` and publishing work only if the owner gave the VM a login, so when one fails, tell them instead of looking for a way around it. The VM's network can refuse a host too, and then they need to know which.";

const opened = ({ min, max }: PortRange) =>
  `Only ports ${min} to ${max} open on their computer, at the same localhost address, so start a server they should see on one of those.`;

type VmExtensionOptions = { copy: boolean; ports: () => Promise<PortRange | undefined> };

export const createVmExtension = ({ copy, ports }: VmExtensionOptions) =>
  defineExtension({
    name: 'durable.vm',
    sections: [
      section(
        'vm',
        async () =>
          `You work in a VM on the owner's computer. ${copy ? COPY : SHARED} ${REST} ${opened((await ports()) ?? MANAGED_PORTS)}`,
      ),
    ],
  });
