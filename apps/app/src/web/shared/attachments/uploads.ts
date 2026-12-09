import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { UploadsApp } from '~/server/uploads/route';

const API = '/api';
const uploads = hc<UploadsApp>(API).uploads;

export const uploadPath = (id: string) => `${API}${uploads[':id'].$path({ param: { id } })}`;

export const uploadFile = (file: File) =>
  call(uploads.$post({ query: { name: file.name } }, { init: { body: file } }));

export const removeUpload = (id: string) =>
  void call(uploads[':id'].remove.$post({ param: { id } })).catch(() => undefined);
