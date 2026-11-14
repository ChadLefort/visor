import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { errorText } from '@visor/ui/api';
import { type FC, useState } from 'react';

import type { PlaceRow } from '../file-editor/file-opener';
import type { Row } from '../finder/FinderResults';
import { codeKeys } from '../queries';
import { LocationPicker } from './LocationPicker';
import { useListedPlaces } from './useListedPlaces';

// What a row was built from, since the list only hands back the row it knows.
const openingFrom =
  (places: readonly PlaceRow[], onOpen: (place: PlaceRow) => void) =>
  ({ id }: Row) => {
    const place = places.find((item) => item.id === id);

    if (place) onOpen(place);
  };

type PlacePickerProps = {
  folder: string;
  label: string;
  placeholder: string;
  places: PlaceRow[];
  onOpen: (place: PlaceRow) => void;
  onClose: () => void;
};

/** A list that's already known, like this file's symbols or problems, filtered as it's typed. */
export const PlacePicker: FC<PlacePickerProps> = ({
  folder,
  label,
  placeholder,
  places,
  onOpen,
  onClose,
}) => (
  <LocationPicker
    folder={folder}
    label={label}
    placeholder={placeholder}
    rows={places}
    onOpen={openingFrom(places, onOpen)}
    onClose={onClose}
  />
);

type ProjectSymbolPickerProps = {
  folder: string;
  search: (query: string) => Promise<PlaceRow[]>;
  onOpen: (place: PlaceRow) => void;
  onClose: () => void;
};

// The server searches as it's typed, and each answer drops any before it.
const useListedSymbols = (
  folder: string,
  query: string,
  search: (q: string) => Promise<PlaceRow[]>,
) =>
  useListedPlaces(
    folder,
    useQuery({
      queryKey: [...codeKeys.symbols(folder), query],
      queryFn: () => search(query),
      placeholderData: keepPreviousData,
      gcTime: 0,
      retry: false,
    }),
  );

export const ProjectSymbolPicker: FC<ProjectSymbolPickerProps> = ({
  folder,
  search,
  onOpen,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const { places, pending, failure } = useListedSymbols(folder, query, search);

  return (
    <LocationPicker
      folder={folder}
      label="Symbols in this project"
      placeholder="Search symbols"
      rows={places}
      empty={pending ? 'Searching…' : 'No matches.'}
      error={failure ? errorText(failure) : undefined}
      onQuery={setQuery}
      onOpen={openingFrom(places, onOpen)}
      onClose={onClose}
    />
  );
};
