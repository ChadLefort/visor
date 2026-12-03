import { useQueryClient } from '@tanstack/react-query';
import { SHORT_NAME } from '@visor/shared/sharing/network-names';
import { isOwnAddress } from '@visor/shared/sharing/sharing';
import { useState } from 'react';

import { checkedTaken, useSetNetworkName, useSetOwnAddress } from './sharing-hooks';

type SharingEdits = { name?: string; address?: string | null };

const SETTING_IDS = { name: 'instances.networkName', address: 'instances.ownAddress' } as const;

export const useSharingDraft = () => {
  const client = useQueryClient();
  const [edits, setEdits] = useState<SharingEdits>({});
  const rename = useSetNetworkName();
  const readdress = useSetOwnAddress();
  const fields = (['name', 'address'] as const).filter((field) => field in edits);

  const drop = (field: keyof SharingEdits) =>
    setEdits((current): SharingEdits =>
      Object.fromEntries(Object.entries(current).filter(([key]) => key !== field)),
    );

  const validate = () => {
    if (edits.name !== undefined && !SHORT_NAME.test(edits.name)) {
      return 'Use lower case letters, numbers and dashes for the network name.';
    }

    if (edits.name !== undefined && checkedTaken(client, edits.name)) {
      return 'That network name is taken. Pick one that shows Available.';
    }

    if (edits.address && !isOwnAddress(edits.address)) {
      return 'Enter the address as https:// and a host, like https://visor.home.lan.';
    }

    return undefined;
  };

  return {
    edits,
    dirty: fields.length > 0,
    settingIds: fields.map((field) => SETTING_IDS[field]),
    change: <F extends keyof SharingEdits>(
      field: F,
      value: SharingEdits[F],
      saved: SharingEdits[F],
    ) => (value === saved ? drop(field) : setEdits((current) => ({ ...current, [field]: value }))),
    validate,
    persist: async () => {
      if (edits.name !== undefined) {
        await rename.mutateAsync({ name: edits.name });
        drop('name');
      }

      if (edits.address !== undefined) {
        await readdress.mutateAsync({ address: edits.address });
        drop('address');
      }
    },
    cancel: () => setEdits({}),
  };
};

export type SharingDraft = ReturnType<typeof useSharingDraft>;
