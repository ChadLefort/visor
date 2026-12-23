import { RemoteWaitingSchema, runtimeLabel } from '@visor/shared/chats/ticket';
import type { RemoteWaiting } from '@visor/shared/chats/ticket';
import { OWN_MACHINE, vmAt } from '@visor/shared/link/vm-address';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import { isPlace, placeOf } from './places';
import type { Place } from './places';
import type { OutsideRecords, Work } from './records';

const InstanceSchema = z.looseObject({ url: z.string() });

type Known = { place: string; address: string; name: string };

type Options = {
  offered: (vm: string) => readonly Place[];
  nameOf: (address: string) => string | undefined;
  records: Pick<OutsideRecords, 'all'>;
};

type LinkedRun = { key: string; instance?: unknown };

export type OutsideSide = {
  shown: (json: string) => string;
  there: (body: unknown) => unknown;
  instance: (value: unknown) => unknown;
  run: <T extends LinkedRun>(origin: string, run: T) => T | undefined;
  waiting: (origin: string, waiting: unknown) => RemoteWaiting | undefined;
};

const isAddress = (value: string) => vmAt(value) !== undefined || URL.canParse(value);

const knownTo = ({ offered, nameOf, records }: Options, vm: string): Known[] => {
  const places = offered(vm);

  const addresses = new Set([
    ...places.map(({ url }) => url),
    ...records.all(vm).map(({ address }) => address),
  ]);

  return [...addresses].map((address) => ({
    address,
    place: placeOf(vm, address),
    name:
      places.find(({ url }) => url === address)?.name ??
      (address === OWN_MACHINE ? runtimeLabel() : (nameOf(address) ?? 'Another instance')),
  }));
};

const withAddresses = (json: string, known: readonly Known[]) =>
  known
    .toSorted((one, other) => other.place.length - one.place.length)
    .reduce(
      (text, { place, address }) =>
        (address === OWN_MACHINE ? text.replaceAll(`](${place}/`, '](/') : text).replaceAll(
          place,
          () => address,
        ),
      json,
    );

export const createOutsideSide = (options: Options, vm: string): OutsideSide => {
  const known = () => knownTo(options, vm);

  const workAt = (match: Pick<Work, 'kind' | 'origin'>, instance: unknown) => {
    const url = InstanceSchema.safeParse(instance).data?.url;
    const found = known().find(({ place, address }) => url === place || url === address);

    const works = options.records
      .all(vm)
      .filter(
        ({ kind, origin, address }) =>
          kind === match.kind && origin === match.origin && address === found?.address,
      );

    return found && { url: found.address, name: found.name, works };
  };

  const placeFor = (value: string) => {
    const found = known().find(({ address }) => address === value);

    if (found) return found.place;

    if (isAddress(value)) {
      throw new RequestError('invalid-request', 'A chat in this VM can’t use that instance.');
    }

    return value;
  };

  const sent = (name: string, value: unknown) => {
    if (name === 'instance' && typeof value === 'string') return placeFor(value);

    if (name === 'instances' && Array.isArray(value)) {
      return value.map((each: unknown) => (typeof each === 'string' ? placeFor(each) : each));
    }

    if (name !== 'url' || typeof value !== 'string') return value;

    return known().find(({ address }) => address === value)?.place ?? value;
  };

  return {
    shown: (json) => (json.includes('https://place-') ? withAddresses(json, known()) : json),
    there: (body): unknown =>
      JSON.parse(JSON.stringify(body), (name, value: unknown) => sent(name, value)),
    instance: (value) => {
      const instance = InstanceSchema.safeParse(value).data;

      if (!instance || !isPlace(instance.url)) return value;

      const found = known().find(({ place }) => place === instance.url);

      return found ? { ...instance, url: found.address, name: found.name } : undefined;
    },
    run: (origin, run) => {
      const at = workAt({ kind: 'run', origin }, run.instance);
      const work = at?.works.find(({ id }) => id === run.key);

      if (!at || !work) return undefined;

      const { key, path } = work;

      return {
        ...run,
        instance: {
          url: at.url,
          name: at.name,
          ...(key ? { key } : {}),
          ...(path ? { path } : {}),
        },
      };
    },
    waiting: (origin, waiting) => {
      const asked = RemoteWaitingSchema.safeParse(waiting).data;
      const at = asked && workAt({ kind: 'chat', origin }, asked.instance);
      const work = at?.works.find(({ key }) => key === asked?.chat.key);

      if (!asked || !at || !work) return undefined;

      return {
        kind: asked.kind,
        instance: { url: at.url, name: at.name },
        chat: { key: asked.chat.key, summary: work.name },
      };
    },
  };
};
