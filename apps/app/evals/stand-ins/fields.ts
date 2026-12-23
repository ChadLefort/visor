import type { Call } from '../chats/case';

type Args = Call['args'];

export const text = (args: Args, field: string) => {
  const value = args[field];

  return typeof value === 'string' ? value : undefined;
};

export const words = (args: Args, field: string) =>
  [args[field]].flat().filter((value) => typeof value === 'string');

export const needed = (args: Args, field: string) => {
  const value = text(args, field);

  if (!value) throw new Error(`${text(args, 'action') ?? 'This'} needs \`${field}\`.`);

  return value;
};
