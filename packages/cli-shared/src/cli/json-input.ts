import { text } from 'node:stream/consumers';

export const readJsonInput = async (): Promise<unknown> => {
  const body = process.stdin.isTTY ? '' : await text(process.stdin);

  return body.trim() ? JSON.parse(body) : {};
};
