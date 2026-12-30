import type { SaysProps } from './Says';

type Read = { data?: readonly unknown[]; error: { message: string } | null };

type Words = { reading: string; none: string };

export const saysOf = ({ data, error }: Read, { reading, none }: Words): SaysProps | undefined => {
  if (error) return { text: error.message, failed: true };

  if (!data) return { text: reading };

  return data.length ? undefined : { text: none };
};
