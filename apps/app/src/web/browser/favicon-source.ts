import { hc } from 'hono/client';

import type { BrowserApp } from '~/server/browser/route';

const API = '/api';
const browser = hc<BrowserApp>(API).browser;

export const faviconSource = (url: string) => `${API}${browser.favicon.$path({ query: { url } })}`;
