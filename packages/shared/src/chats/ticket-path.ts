import { apiPath } from '../api/api-paths';

export const ticketPath = (key: string) => apiPath('chat', { key });
