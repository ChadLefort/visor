import type { FC } from 'react';

import { FilterMenu } from './FilterMenu';
import type { MenuOption } from './FilterMenu';

type PageFilterGroup = {
  key: string;
  title: string;
  options: readonly MenuOption[];
  value: readonly string[];
};

type PageFilterProps = {
  label: string;
  groups: readonly PageFilterGroup[];
  onChange: (value: Record<string, string[]>) => void;
};

export const PageFilter: FC<PageFilterProps> = ({ label, groups, onChange }) => {
  const inGroup = (key: string) => (id: string) => `${key}:${id}`;

  return (
    <FilterMenu
      iconOnly
      label={label}
      options={groups.flatMap(({ key, title, options }) =>
        options.map((option) => ({ ...option, id: inGroup(key)(option.id), group: title })),
      )}
      value={groups.flatMap(({ key, value }) => value.map(inGroup(key)))}
      onChange={(next) =>
        onChange(
          Object.fromEntries(
            groups.map(({ key, value, options }) => {
              const ids = new Set([...options.map((option) => option.id), ...value]);

              return [key, [...ids].filter((id) => next.includes(inGroup(key)(id)))];
            }),
          ),
        )
      }
    />
  );
};
