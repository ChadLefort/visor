import {
  InstanceColorSchema,
  type InstanceIcon,
  InstanceIconSchema,
  InstanceNameSchema,
} from '@visor/shared/instances';
import { VISOR_SERVICE } from '@visor/shared/network-names';
import { isOwnAddress } from '@visor/shared/sharing';
import * as z from 'zod';

import type { MdnsTools } from './mdns';

const BROWSE_MS = 1500;
const MOST = 20;

/** Another Visor sharing on this network, as its advertisement describes it. Nothing here is trusted. */
export type Found = {
  id: string;
  name: string;
  url: string;
  color?: string;
  icon?: InstanceIcon;
  /** Its certificate authority's SHA-256, which linking checks again over the wire. */
  ca?: string;
};

const TxtSchema = z.object({
  id: z.string().regex(/^[0-9a-f]{16}$/),
  v: z.string(),
  url: z.string().max(2048).refine(isOwnAddress),
  name: z.optional(InstanceNameSchema).catch(undefined),
  color: z.optional(InstanceColorSchema).catch(undefined),
  icon: z.optional(InstanceIconSchema).catch(undefined),
  ca: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional()
    .catch(undefined),
});

/** One advertisement's TXT pairs, checked, with its service name as the fallback name. */
export const foundFrom = (service: string, pairs: string[]): Found | undefined => {
  const txt = Object.fromEntries(
    pairs.flatMap((pair) => {
      const at = pair.indexOf('=');

      return at > 0 ? [[pair.slice(0, at), pair.slice(at + 1)]] : [];
    }),
  );

  const parsed = TxtSchema.safeParse(txt);

  if (!parsed.success) return undefined;

  const { id, url, name, color, icon, ca } = parsed.data;
  const fallback = InstanceNameSchema.safeParse(service.slice(0, 40).trim());

  return {
    id,
    url,
    name: name ?? (fallback.success ? fallback.data : new URL(url).hostname),
    ...(color ? { color } : {}),
    ...(icon ? { icon } : {}),
    ...(ca ? { ca } : {}),
  };
};

// "12:00:00.000  Add  3  6 local.  _visor._tcp.  Mac M3": the name is the rest of the row.
export const browsedNames = (output: string) => [
  ...new Set(
    output.split('\n').flatMap((line) => {
      const match = /^\S+\s+Add\s+\d+\s+\d+\s+local\.\s+_visor\._tcp\.\s+(.+)$/.exec(line.trim());

      return match?.[1] ? [match[1]] : [];
    }),
  ),
];

// dns-sd -L prints the TXT pairs on the line after "can be reached at", spaces in values escaped.
export const lookedUpPairs = (output: string) => {
  const lines = output.split('\n');
  const at = lines.findIndex((line) => line.includes('can be reached at'));
  const txt = at === -1 ? '' : (lines[at + 1] ?? '').trim();

  return (txt.match(/(?:\\.|[^\s\\])+/g) ?? []).map((pair) => pair.replace(/\\(.)/g, '$1'));
};

const browseBonjour = async (tools: MdnsTools) => {
  const names = browsedNames(
    await tools.run(['/usr/bin/dns-sd', '-B', VISOR_SERVICE, 'local.'], BROWSE_MS),
  ).slice(0, MOST);

  return Promise.all(
    names.map(async (name) =>
      foundFrom(
        name,
        lookedUpPairs(
          await tools.run(['/usr/bin/dns-sd', '-L', name, VISOR_SERVICE, 'local.'], BROWSE_MS),
        ),
      ),
    ),
  );
};

// avahi-browse -p prints "=;eth0;IPv4;Mac M3;_visor._tcp;local;host.local;10.0.1.20;3141;"id=…" "v=1"".
export const avahiFound = (output: string) =>
  output.split('\n').flatMap((line) => {
    const fields = line.split(';');

    if (fields[0] !== '=' || fields.length < 10) return [];

    const pairs = [
      ...fields
        .slice(9)
        .join(';')
        .matchAll(/"((?:[^"\\]|\\.)*)"/g),
    ].map((match) => match[1] ?? '');

    const found = foundFrom(
      (fields[3] ?? '').replace(/\\(\d{3})/g, (_, code: string) =>
        String.fromCharCode(Number(code)),
      ),
      pairs,
    );

    return found ? [found] : [];
  });

/** Visors advertising on this network now, asked for a moment, this one left out. */
export const browseVisors = async (tools: MdnsTools, self: string) => {
  let found: (Found | undefined)[] = [];

  if (tools.platform === 'darwin') found = await browseBonjour(tools);
  else {
    const avahi = tools.which('avahi-browse');

    if (avahi) found = avahiFound(await tools.run([avahi, '-rpt', VISOR_SERVICE], BROWSE_MS * 2));
  }

  const byId = new Map<string, Found>();

  for (const item of found) if (item && item.id !== self) byId.set(item.id, item);

  return [...byId.values()];
};
