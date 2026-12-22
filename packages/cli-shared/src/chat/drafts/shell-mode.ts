const SHELL = /^(!!?)\s*([\s\S]+)$/;

export const isShell = (text: string) => text.startsWith('!');

export const shellCommand = (text: string) => {
  const [, mark, command] = SHELL.exec(text) ?? [];

  return command ? { command, shared: mark === '!' } : undefined;
};
