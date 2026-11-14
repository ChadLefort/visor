import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RenamedOwnerSchema } from '@visor/shared/auth';
import { OkSchema } from '@visor/shared/responses';
import { post, request } from '@visor/ui/api';

import { useSession } from '@/web/auth/queries';
import { SESSION_KEY } from '@/web/data/query-keys';

const PHOTO_PATH = '/api/profile/photo';
const PHOTO_KEY = ['owner-photo'] as const;
const PHOTO_SIZE = 256;
const PROFILE_SAVE_KEY = ['profile-save'] as const;

const readAsDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.addEventListener('load', () => resolve(String(reader.result)));
    reader.addEventListener('error', () => reject(new Error('The photo could not be read.')));
    reader.readAsDataURL(blob);
  });

/** The owner's photo as a data URL, or null before they add one. */
export const useOwnerPhoto = () =>
  useQuery({
    queryKey: PHOTO_KEY,
    queryFn: async ({ signal }) => {
      const response = await fetch(PHOTO_PATH, { credentials: 'same-origin', signal });

      if (response.status === 404) return null;

      if (!response.ok) throw new Error('The photo is unavailable.');

      return readAsDataUrl(await response.blob());
    },
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

export const ownerInitials = (name: string | undefined) =>
  (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => [...part][0]?.toUpperCase())
    .join('');

/** The signed-in owner's name, for the conversation and their avatar. */
export const useOwnerName = () => useSession().data?.owner?.name;

// The middle square of the picture, small enough to send and sharp enough for an avatar.
const squarePhoto = async (file: Blob) => {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement('canvas');

  canvas.width = PHOTO_SIZE;
  canvas.height = PHOTO_SIZE;
  canvas
    .getContext('2d')
    ?.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      PHOTO_SIZE,
      PHOTO_SIZE,
    );
  image.close();

  return canvas.toDataURL('image/webp', 0.9);
};

export const useSavePhoto = () => {
  const client = useQueryClient();

  return useMutation({
    mutationKey: PROFILE_SAVE_KEY,
    mutationFn: async (file: Blob) => {
      const photo = await squarePhoto(file);

      await request(PHOTO_PATH, OkSchema, { method: 'PUT', body: JSON.stringify({ photo }) });

      return photo;
    },
    onSuccess: (photo) => client.setQueryData(PHOTO_KEY, photo),
  });
};

export const useRemovePhoto = () => {
  const client = useQueryClient();

  return useMutation({
    mutationKey: PROFILE_SAVE_KEY,
    mutationFn: () => request(PHOTO_PATH, OkSchema, { method: 'DELETE' }),
    onSuccess: () => client.setQueryData(PHOTO_KEY, null),
  });
};

export const useRenameOwner = () => {
  const client = useQueryClient();

  return useMutation({
    mutationKey: PROFILE_SAVE_KEY,
    mutationFn: (name: string) => post('/api/profile', RenamedOwnerSchema, { name }),
    onSuccess: () => client.invalidateQueries({ queryKey: SESSION_KEY }),
  });
};

/** Waits for the name and photo saves under way, and says whether they all went through. */
export const profileSaved = (client: QueryClient) => {
  const cache = client.getMutationCache();
  const pending = cache.findAll({ mutationKey: PROFILE_SAVE_KEY, status: 'pending' });

  return new Promise<boolean>((resolve) => {
    const settle = () => {
      if (pending.some((mutation) => mutation.state.status === 'pending')) return;

      unsubscribe();
      resolve(pending.every((mutation) => mutation.state.status === 'success'));
    };

    const unsubscribe = cache.subscribe(settle);

    settle();
  });
};
