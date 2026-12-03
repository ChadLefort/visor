import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { errorText } from '@visor/ui/api';
import { useState } from 'react';
import type { FC } from 'react';

import type { PlaceRow } from '../file-editor/file-opener';
import type { Row } from '../finder/FinderResults';
import { codeKeys } from '../queries';
import { LocationPicker } from './LocationPicker';
import { useListedPlaces } from './useListedPlaces';

const openingFrom =
  (places: readonly PlaceRow[], onOpen: (place: PlaceRow) => void) =>
  ({ id }: Row) => {
    const place = places.find((item) => item.id === id);

    if (place) onOpen(place);
  };

type PlacePickerProps = {
  directory: string;
  label: string;
  placeholder: string;
  places: PlaceRow[];
  onOpen: (place: PlaceRow) => void;
  onClose: () => void;
};

export const PlacePicker: FC<PlacePickerProps> = ({
  directory,
  label,
  placeholder,
  places,
  onOpen,
  onClose,
}) => (
  <LocationPicker
    directory={directory}
    label={label}
    placeholder={placeholder}
    rows={places}
    onOpen={openingFrom(places, onOpen)}
    onClose={onClose}
  />
);

type ProjectSymbolPickerProps = {
  directory: string;
  search: (query: string) => Promise<PlaceRow[]>;
  onOpen: (place: PlaceRow) => void;
  onClose: () => void;
};

const useListedSymbols = (
  directory: string,
  query: string,
  search: (q: string) => Promise<PlaceRow[]>,
) =>
  useListedPlaces(
    directory,
    useQuery({
      queryKey: [...codeKeys.symbols(directory), query],
      queryFn: () => search(query),
      placeholderData: keepPreviousData,
      gcTime: 0,
      retry: false,
    }),
  );

export const ProjectSymbolPicker: FC<ProjectSymbolPickerProps> = ({
  directory,
  search,
  onOpen,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const { places, pending, failure } = useListedSymbols(directory, query, search);

  return (
    <LocationPicker
      directory={directory}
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
