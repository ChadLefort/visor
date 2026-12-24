import { basename, dirname } from 'node:path';

import { useQuery } from '@tanstack/react-query';
import { runCapture } from '@visor/cli-shared/process/shell';
import type { Ticket } from '@visor/shared/chats/ticket';

import { CHAT_PLACE_KEY } from '../backend/query-keys';

export type ChatPlace = {
  folder: string;
  repository: string;
  name: string;
  branch?: string;
};

const git = async (...args: string[]) => {
  const { exitCode, stdout } = await runCapture('git', ['rev-parse', ...args]);

  return exitCode === 0 ? stdout.trim() : undefined;
};

const readCheckout = async () => {
  const [top, common] = await Promise.all([
    git('--show-toplevel'),
    git('--path-format=absolute', '--git-common-dir'),
  ]);

  if (!top) return undefined;

  return { top, repository: common && basename(common) === '.git' ? dirname(common) : top };
};

export const readRepositoryHere = async () => (await readCheckout())?.repository;

export const readChatPlace = async (): Promise<ChatPlace> => {
  const [checkout, branch] = await Promise.all([readCheckout(), git('--abbrev-ref', 'HEAD')]);
  const folder = checkout?.top ?? process.cwd();
  const repository = checkout?.repository ?? folder;

  return { folder, repository, name: basename(repository), branch };
};

export const useChatPlace = () =>
  useQuery({ queryKey: CHAT_PLACE_KEY, queryFn: readChatPlace, staleTime: Infinity }).data;

export const isInPlace = (
  { repository, workspace }: Pick<Ticket, 'repository' | 'workspace'>,
  place: ChatPlace,
) => repository === place.repository || workspace === place.folder || repository === place.folder;
