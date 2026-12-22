import { defineExtension, section } from '@earendil-works/pi-durable';

const COPY =
  "The project here is a copy. Only commits can go back to the owner's own checkout, when they bring them back in Visor, so say so when you leave finished work uncommitted.";

const SHARED = "The project's files are the owner's own, shared with the VM.";

const REST =
  "Nothing else of theirs is here: no other files, apps, browser tabs, memory from earlier chats or logins. Pushing, `gh` and publishing work only if the owner gave the VM a login, so when one fails, tell them instead of looking for a way around it. The VM's network can refuse a host too, and then they need to know which. A server you start opens on their computer at the same localhost port.";

export const createVmExtension = ({ copy }: { copy: boolean }) =>
  defineExtension({
    name: 'durable.vm',
    sections: [
      section(
        'vm',
        async () => `You work in a VM on the owner's computer. ${copy ? COPY : SHARED} ${REST}`,
      ),
    ],
  });
