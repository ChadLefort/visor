import { NEEDS_EVENT, NeedsSchema } from '@visor/shared/needs-you/needs-you-rows';

export const listenToNeeds = (response: Response) => {
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let text = '';

  if (!reader) throw new Error('The stream has no body.');

  const next = async (): Promise<{ event: string; data: string } | undefined> => {
    for (let end = text.indexOf('\n\n'); end === -1; end = text.indexOf('\n\n')) {
      const { done, value } = await reader.read();

      if (done) return undefined;

      text += decoder.decode(value, { stream: true });
    }

    const end = text.indexOf('\n\n');
    const block = text.slice(0, end);

    text = text.slice(end + 2);

    return {
      event: /^event: (.*)$/m.exec(block)?.[1] ?? 'message',
      data: /^data: ?(.*)$/m.exec(block)?.[1] ?? '',
    };
  };

  const needs = async () => {
    for (let heard = await next(); heard; heard = await next()) {
      if (heard.event === NEEDS_EVENT) return NeedsSchema.parse(JSON.parse(heard.data));
    }

    return undefined;
  };

  return { next, needs, cancel: () => reader.cancel() };
};
