import { z } from 'zod';

const ProcessReportSchema = z.object({
  header: z.object({ glibcVersionRuntime: z.optional(z.unknown()) }),
});

export const nativeDefines = (
  platform: NodeJS.Platform,
  report: unknown,
): Record<string, string> => {
  if (platform !== 'linux') return {};

  const parsed = ProcessReportSchema.safeParse(report);

  if (!parsed.success) {
    throw new Error('Cannot determine the build host libc from its process report.');
  }

  const glibc = parsed.data.header.glibcVersionRuntime;

  // A standalone executable must embed its host libc, not select a foreign package at runtime.
  return { 'process.env.OPENTUI_LIBC': JSON.stringify(glibc ? 'glibc' : 'musl') };
};
