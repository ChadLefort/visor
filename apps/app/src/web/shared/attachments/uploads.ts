import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { UploadsApp } from '~/server/uploads/route';

const uploads = hc<UploadsApp>('/api').uploads;

export const uploadPath = (id: string) => `/api/uploads/${id}`;

export const uploadFile = (file: File) =>
  call(uploads.$post({ query: { name: file.name } }, { init: { body: file } }));

export const removeUpload = (id: string) =>
  void call(uploads[':id'].remove.$post({ param: { id } })).catch(() => undefined);
