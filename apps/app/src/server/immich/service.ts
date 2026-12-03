import type {
  ImmichSettingsView,
  ImmichStatus,
  ImmichUpdate,
} from '@visor/shared/integrations/immich';

import { connected, failing, NOT_SET_UP } from '~/server/connectors/connection';
import type { SecretRow } from '~/server/database/secret-rows';

import { createImmichClient, ImmichSearchRefusedError } from './client';
import type { ImmichPhoto } from './client';
import { applyImmichUpdate, createImmichConfigStore } from './config';
import { createFaceCache } from './faces';
import { createPhotoCache } from './photos';
import { subjectFocus } from './subject';

const connectionOf = (keySet: boolean, status: ImmichStatus | undefined) => {
  if (!keySet || !status) return NOT_SET_UP;

  return status.connected ? connected('Connected') : failing("Can't reach it");
};

export type ImmichOptions = {
  row: SecretRow;
  folder: string;
  fetch?: typeof fetch;
};

export const openImmich = ({ row, folder: directory, fetch }: ImmichOptions) => {
  const config = createImmichConfigStore(row);
  const client = createImmichClient(config.read, fetch);
  const photos = createPhotoCache({ folder: directory, preview: client.preview });

  const faces = createFaceCache({
    folder: directory,
    client,
    subject: async (assetId, signal) => subjectFocus(await client.thumbnail(assetId, signal)),
  });

  let searchRefused = false;

  // The photos, each with where to keep it when it's cropped: its faces when Immich found any, else
  // its subject. A key that can't search is remembered, to say so in Settings.
  const withFocus = async (listing: Promise<ImmichPhoto[]>) => {
    const listed = await listing.catch((error: unknown) => {
      searchRefused = error instanceof ImmichSearchRefusedError;
      throw error;
    });

    searchRefused = false;

    const focus = await faces.focus(listed);

    return listed.map(({ id }) => {
      const point = focus.get(id);

      return { id, ...(point ? { focus: point } : {}) };
    });
  };

  // Whether the key may say where faces are, tried on one photo so Settings can say so at once.
  const probeFaces = async () => {
    const photo = await client.sample().catch(() => undefined);

    if (photo) await faces.probe(photo.id);
  };

  const check = async (): Promise<ImmichStatus | undefined> => {
    if (!(await client.configured())) return undefined;

    try {
      const [albums] = await Promise.all([client.albums(), probeFaces()]);

      return { connected: true, albums: albums.length };
    } catch (error) {
      return {
        connected: false,
        error: error instanceof Error ? error.message : 'Immich did not answer.',
      };
    }
  };

  const view = async (status: ImmichStatus | undefined): Promise<ImmichSettingsView> => {
    const { url, key } = await config.read();

    return {
      ...(url ? { url } : {}),
      keySet: Boolean(key),
      ...(status ? { status } : {}),
      connection: connectionOf(Boolean(key), status),
      facts:
        status?.albums === undefined
          ? []
          : [`${status.albums} ${status.albums === 1 ? 'album' : 'albums'}`],
    };
  };

  return {
    configured: client.configured,
    /** Tries the saved key each time, since Immich may have come and gone. */
    settings: async () => view(await check()),
    save: async (input: ImmichUpdate) => {
      const current = await config.read();
      const next = applyImmichUpdate(current, input);

      await config.write(next);

      if (next.url !== current.url) {
        searchRefused = false;
        faces.clear();
        await photos.clear();
      }

      return view(await check());
    },
    albums: client.albums,
    facesRefused: faces.refused,
    settled: faces.settled,
    /** Whether Immich last refused to search the library, for want of `asset.read`. */
    searchRefused: () => searchRefused,
    assets: (albumId: string, signal?: AbortSignal) => withFocus(client.assets(albumId, signal)),
    recent: (signal?: AbortSignal) => withFocus(client.recent(signal)),
    /**
     * A JPEG at most 1280 wide with a strong ETag and immutable caching, read from disk after the
     * first time. Check the asset is among the frame's photos before asking.
     */
    photo: (assetId: string, signal?: AbortSignal, ifNoneMatch?: string | null) =>
      photos.response(assetId, signal, ifNoneMatch),
  };
};

export type Immich = ReturnType<typeof openImmich>;
