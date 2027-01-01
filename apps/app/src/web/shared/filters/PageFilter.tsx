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
  onClear?: () => void;
};

const withChosen = (options: readonly MenuOption[], value: readonly string[]) => [
  ...options,
  ...value
    .filter((id) => !options.some((option) => option.id === id))
    .map((id) => ({ id, label: id })),
];

export const PageFilter: FC<PageFilterProps> = ({ label, groups, onChange, onClear }) => {
  const inGroup = (key: string) => (id: string) => `${key}:${id}`;

  return (
    <FilterMenu
      iconOnly
      label={label}
      options={groups.flatMap(({ key, title, options, value }) =>
        withChosen(options, value).map((option) => ({
          ...option,
          id: inGroup(key)(option.id),
          group: title,
        })),
      )}
      value={groups.flatMap(({ key, value }) => value.map(inGroup(key)))}
      onChange={(next) =>
        onChange(
          Object.fromEntries(
            groups.map(({ key, value, options }) => [
              key,
              withChosen(options, value)
                .map(({ id }) => id)
                .filter((id) => next.includes(inGroup(key)(id))),
            ]),
          ),
        )
      }
      onClear={onClear}
    />
  );
};
