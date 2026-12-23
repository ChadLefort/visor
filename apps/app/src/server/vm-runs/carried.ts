import { stableKey } from '~/server/chats/chat-key';
import { slug } from '~/server/orchestration/remote-landing';

import type { StartRun } from './passed';

const HEADER_LIMIT = 4 * 1024 * 1024;

export const carriedAs = ({ origin, stem, run, title, carry }: StartRun) => {
  const part = slug(title).slice(0, 40).replace(/-$/, '') || 'run';
  const unique = stableKey('carried', [origin, run, carry?.branch ?? '']).slice(-6);

  const start = stem ?? (slug(origin).slice(0, 64).replace(/-$/, '') || 'run');

  return [start, part, unique].join('-');
};

export const renameBundled = async (file: string, from: string, to: string, dest: string) => {
  const source = Bun.file(file);
  const start = Buffer.from(await source.slice(0, HEADER_LIMIT).arrayBuffer());
  const end = start.indexOf('\n\n');
  const [first = '', ...lines] = start.subarray(0, Math.max(end, 0)).toString('latin1').split('\n');
  const wanted = Buffer.from(`refs/heads/${from}`).toString('latin1');
  const refs = lines.filter((line) => /^[0-9a-f]/.test(line));

  if (!first.startsWith('# v') || refs.length !== 1 || !refs[0]?.endsWith(` ${wanted}`)) {
    return false;
  }

  const renamed = lines.map((line) =>
    line === refs[0] ? `${line.slice(0, -wanted.length)}refs/heads/${to}` : line,
  );

  const writer = Bun.file(dest).writer();

  await writer.write(Buffer.from([first, ...renamed].join('\n'), 'latin1'));

  for await (const chunk of source.slice(end).stream()) {
    await writer.write(chunk);
    await writer.flush();
  }

  await writer.end();

  return true;
};
