import { MAX_UPLOAD_BYTES } from '@visor/shared/uploads';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { UploadsApp } from '@/server/uploads/route';

import { base64 } from './images';

const uploads = hc<UploadsApp>('/api').uploads;

export const uploadPath = (id: string) => `/api/uploads/${id}`;

export const uploadFile = async (file: File) => {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(`${file.name} is over 25 MB.`);

  return call(uploads.$post({ json: { name: file.name, data: await base64(file) } }));
};

// Taken off before sending, so nothing will ever point at it.
export const removeUpload = (id: string) =>
  void call(uploads[':id'].remove.$post({ param: { id } })).catch(() => undefined);
