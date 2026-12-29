import * as z from 'zod/mini';

export const StorageRemovalSchema = z.enum(['archived', 'screenshots']);

export type StorageRemoval = z.infer<typeof StorageRemovalSchema>;

export const StorageRemovalRequestSchema = z.object({
  keys: z.array(z.string().check(z.maxLength(200))).check(z.maxLength(10_000)),
});

export type StoragePart = {
  id: StorageRemoval | 'messages' | 'rest';
  name: string;
  about: string;
  bytes: number;
  remove?: { label: string; title: string; body: string; keys: string[] };
};

export type StorageChat = {
  key: string;
  title: string;
  updatedAt: string;
  bytes: number;
  screenshots: number;
};

export type StorageFiles = { id: string; name: string; about: string; bytes: number };

export type StorageView = {
  used: number;
  spare: number;
  diskFree: number;
  parts: StoragePart[];
  largest: StorageChat[];
  files: StorageFiles[];
};

export type StorageRemoved = {
  view: StorageView;
  kept: string[];
};
