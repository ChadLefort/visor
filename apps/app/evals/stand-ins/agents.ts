import type { Call } from '../chats/case';
import { needed, text } from './fields';

export const createHandOff = () => {
  let started = 0;

  return (args: Call['args']) => {
    if (args.action === 'chat') {
      return `Started the chat "${needed(args, 'prompt').slice(0, 30)}". The owner sees it under Chats.`;
    }

    const resumed = text(args, 'resume');

    if (resumed) {
      if (resumed !== 'sub-1') throw new Error(`No subagent ${resumed}.`);

      return 'Subagent sub-1 finished:\nWith people at 0, share returns Infinity, or NaN when total is 0 too.';
    }

    if (!args.role) throw new Error('A new subagent needs `role`.');

    started += 1;

    return args.background === false
      ? `Subagent sub-${started} finished:\nOne finding: share divides without checking people.`
      : `Subagent sub-${started} is working in the background. Its report arrives as a message.`;
  };
};

export const run = (args: Call['args']) => {
  switch (text(args, 'action')) {
    case 'start':
      return `Proposed ${Array.isArray(args.parts) ? args.parts.length : 0} part(s). Nothing starts until the owner presses Start. Stop here.`;
    case 'message':
      needed(args, 'message');

      return `Sent to "${needed(args, 'run')}". It reports here when it settles or needs the owner.`;
    case 'stop':
      return `Stopped "${needed(args, 'run')}".`;
    case 'continue':
      return `"${needed(args, 'run')}" carries on through ${needed(args, 'stage')}, and reports here as it goes.`;
    case 'move':
      needed(args, 'run');

      return `Asked it to commit and say where it got to. Once it has, a new run on ${needed(args, 'instance')} carries the part on, and reports here.`;
    default:
      needed(args, 'command');

      return `Started on ${needed(args, 'instance')}. The exit code and the end of the output come back here as a report when it finishes.`;
  }
};

const SERVICE = 'web';

export const prepareWorkspace = (root: string) => (args: Call['args']) => {
  const services = Array.isArray(args.services) ? args.services : [];
  const unknown = services.filter((service) => service !== SERVICE);
  const branch = needed(args, 'branch');

  if (unknown.length) {
    throw new Error(
      `This repository has no service ${unknown.join(', ')}. It can run "${SERVICE}" (the dev server).`,
    );
  }

  const running = services.length
    ? `${SERVICE} runs at http://${branch}.localhost`
    : `No services started. This repository can run "${SERVICE}" (the dev server).`;

  return `The worktree for ${branch} is ready at ${root}, which is now your working directory. ${running}`;
};
