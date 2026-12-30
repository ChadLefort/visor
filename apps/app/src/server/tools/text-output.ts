export const textOutput = (text: string) => ({ output: [{ type: 'text' as const, text }] });

export const ended = (text: string) => ({
  ...textOutput(text),
  control: { terminate: true as const },
});
