import * as z from 'zod/mini';

export const ClockTimeSchema = z.iso.time({ precision: -1, error: 'Give the time as HH:MM.' });
