import * as z from 'zod/mini';

const NativeEventSchema = z.object({ data: z.looseObject({}) });

export const eventData = (event: unknown) => NativeEventSchema.safeParse(event).data?.data;
