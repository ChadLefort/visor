import * as z from 'zod/mini';

const NativeEventSchema = z.object({ data: z.looseObject({}) });

export const eventData = (event: unknown) => NativeEventSchema.safeParse(event).data?.data;

const NewWindowSchema = z.object({ url: z.string() });

export const newWindowUrl = (event: unknown) =>
  NewWindowSchema.safeParse(eventData(event)?.detail).data?.url;
