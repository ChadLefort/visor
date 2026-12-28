const LOGINS = "It has only the logins you've given devvm.";

export const VM_WORDS = {
  runsIn: 'Runs in',
  named: '{name} VM',
  own: { label: 'Its own VM', description: 'Made along with its worktree' },
  copy: 'Works on its own copy of the code',
  mounted: 'Works on your files in {folder}',
  runtimeFailed: "Couldn't change where it runs",
  stopped: 'This chat’s VM is stopped. Start it to carry on here.',
  start: 'Start the VM',
  starting: 'Starting the VM…',
  startFailed: "Couldn't start the VM",
  removeChat: 'Remove this chat',
  commitsStay: 'Commits stay in the VM',
  bringBack: 'Bring commits back',
  bringingBack: 'Bringing commits back...',
  bringBackFailed: "Couldn't bring the commits back",
  project:
    'Where new chats in this project run. A new VM is made with the first one, and works on its own copy of the code.',
  council: 'This council ran in a VM, so it differed from its file:',
  updateTools: {
    action: 'Update tools',
    pending: 'Updating tools…',
    failed: "Couldn't update the tools in {label}",
  },
  rebuild: {
    action: 'Rebuild',
    pending: 'Rebuilding…',
    failed: "Couldn't rebuild {label}",
    title: 'Rebuild {label}?',
    goes: "If the VM's image has changed, this deletes Docker's images, containers and volumes in it, and programs installed outside its home folder.",
    stays: "The project's files and the VM's home folder stay.",
  },
  delete: {
    action: 'Delete VM',
    pending: 'Deleting...',
    title: 'Delete {label}?',
    chats:
      'This deletes the VM {name}, every chat inside it and their messages, archived chats too.',
    listed: 'Chats that go now: {chats}.',
    shared:
      'This VM’s folder, {folder}, is shared with other projects: {projects}. They lose the VM too.',
    copy: 'The project’s files on this computer stay.',
    mounted:
      'Files in its folder stay. Crons and worktrees that use this VM can’t run commands until you pick another.',
    done: 'Deleted {label}',
  },
  cron: {
    label: 'Run in a VM',
    note: 'Runs in a VM',
    install: 'Install devvm from devvm.dev to run this cron in a VM.',
    update: "Update your Visor CLI to run this cron in a VM. The one in use can't make VMs.",
    project: `Each run works in the project's VM, which Visor makes if there isn't one. ${LOGINS}`,
    shared: `Each run works in a VM that crons without a project share. ${LOGINS}`,
    model: 'Runs use your default model, or another one you’re signed in to if that’s Antigravity.',
  },
} as const;
