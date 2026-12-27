import { docsUrl } from '../site';

export const LINK_HELP = {
  label: 'How linking works',
  body: 'Linked Visors form a group. They can run commands on each other and sign in as you, so only link machines that are yours. Click Link beside one under Nearby, on either machine. If one of them is in a group, the other joins it. For a Visor on another network, use an invite code.',
  link: 'Read how to link instances',
  url: docsUrl('settings/instances/#link-instances'),
} as const;

export const LINK_WORDS = {
  title: 'Linked instances',
  about: 'They share your profile and preferences, and notifications go to the leader.',
  here: 'This instance',
  leads: 'Leads',
  lead: 'Make it lead',
  leadFailed: "Couldn't make {name} lead",
  leave: 'Leave',
  leaveFailed: "Couldn't leave the group",
  remove: 'Remove',
  removeFailed: "Couldn't remove {name}",
  invite: 'Invite an instance',
  inviteFailed: "Couldn't make an invite code",
  inviteHelp: 'Paste it on the other instance within ten minutes.',
  backendsFailed: "Couldn't check backends.",
} as const;

export const LINK_SYNC = {
  switches: [
    { key: 'todos', id: 'instances.syncTodos', label: 'Sync todos', what: 'todo sync' },
    {
      key: 'calendar',
      id: 'instances.syncCalendar',
      label: 'Sync the calendar',
      what: 'calendar sync',
    },
  ],
  note: "Turning one on merges every instance's list, so anything made on two shows twice.",
} as const;

export const VM_INSTANCES = {
  setting: 'vmsUseInstances',
  label: 'Let VMs use your instances',
  description:
    'An agent in a VM can then start work on this computer and your linked instances, outside the VM.',
  failed: "Couldn't change what VMs can use",
} as const;

export const NEARBY_WORDS = {
  title: 'Nearby',
  about:
    'Before linking, check its address and certificate match what it shows under Share on this network.',
  none: 'No other Visors on this network',
  noneHelp:
    'Turn on Share on this network on the other Visor, or link one elsewhere with an invite code.',
  allLinked: 'Every Visor on this network is linked.',
  link: 'Link',
} as const;

export const withName = (words: string, name: string) => words.replace('{name}', () => name);
