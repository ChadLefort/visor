import { isLocalHostname } from '@visor/shared/network-names';
import { nearbyKey } from '@visor/shared/sharing';
import { type Found, foundFrom } from '@visor/shared/sharing-adverts';

// "12:00:00.000  Add  3  6 local.  _visor._tcp.  Lab Mac": the name is the rest of the row.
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

// avahi-browse -p prints "=;eth0;IPv4;Lab Mac;_visor._tcp;local;host.local;10.0.1.20;3141;"id=…" "v=1"".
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

/** A Visor nearby that linking with a code can reach: where it is and its authority's SHA-256. */
export type Linkable = Found & { ca: string };

// Linking with a code pins the authority behind a `.local` name, so a Visor counts when it has
// one: its address, or the one it names beside its owner's own address.
const pinnable = (item: Found) => isLocalHostname(new URL(item.url).hostname) || item.local;

/**
 * Visors advertising on this network now, asked for a moment, this one left out. Anyone on the
 * network can advertise anything, so each distinct id, authority and address is its own row: one
 * copying another's id never replaces it. Only one with an authority and a `.local` address to
 * pin it at counts.
 */
export const browseVisors = async (
  mdns: { browse: () => Promise<(Found | undefined)[]> },
  self: string,
) => {
  const rows = new Map<string, Linkable>();

  for (const item of await mdns.browse()) {
    if (!item?.ca || item.id === self || !pinnable(item)) continue;

    const row = { ...item, ca: item.ca };

    rows.set(nearbyKey(row), row);
  }

  return [...rows.values()];
};
