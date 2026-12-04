import type { Row } from '../finder/FinderResults';
import type { CallDirection } from '../lsp/calls';
import type { CodeLocation } from '../lsp/file-editor-lsp';

type FileOpener = (path: string, line?: number) => boolean;

export type ReferenceList = {
  directory: string;
  name: string;
  locations: CodeLocation[];
  onOpen: (location: CodeLocation) => void;
};

export type PlaceRow = Row & { line: number; column: number };

export type EditorDialog =
  | ({ kind: 'references' } & ReferenceList)
  | { kind: 'actions'; label?: string; actions: { title: string; run: () => void }[] }
  | {
      kind: 'places';
      directory: string;
      label: string;
      placeholder: string;
      places: PlaceRow[];
      onOpen: (place: PlaceRow) => void;
    }
  | {
      kind: 'project-symbols';
      directory: string;
      search: (query: string) => Promise<PlaceRow[]>;
      onOpen: (place: PlaceRow) => void;
    }
  | {
      kind: 'calls';
      directory: string;
      name: string;
      asked: string;
      find: (direction: CallDirection) => Promise<PlaceRow[]>;
      onOpen: (place: PlaceRow) => void;
    }
  | { kind: 'diff'; ticketKey: string; file: string };

export type HistoryDirection = 'back' | 'forward';

type FileConnection = {
  open: FileOpener;
  files: () => readonly string[];
  stepHistory?: (direction: HistoryDirection) => boolean;
};

export const createEditorNavigation = () => {
  let connection: FileConnection | undefined;
  let dialogs: ((dialog: EditorDialog) => void) | undefined;
  let arrival: { path: string; line: number; column: number } | undefined;

  return {
    connect: (next: FileConnection) => {
      connection = next;

      return () => {
        if (connection === next) connection = undefined;
      };
    },
    connectDialogs: (next: (dialog: EditorDialog) => void) => {
      dialogs = next;

      return () => {
        if (dialogs === next) dialogs = undefined;
      };
    },
    openFile: (path: string, line?: number, column = 1) => {
      if (line !== undefined) arrival = { path, line, column };

      return connection?.open(path, line) ?? false;
    },
    stepHistory: (direction: HistoryDirection) => connection?.stepHistory?.(direction) ?? false,
    listedFiles: () => connection?.files() ?? [],
    arrivalColumn: (path: string, line: number) =>
      arrival?.path === path && arrival.line === line ? arrival.column : 1,
    showEditorDialog: (dialog: EditorDialog) => {
      dialogs?.(dialog);

      return Boolean(dialogs);
    },
  };
};

export type EditorNavigation = ReturnType<typeof createEditorNavigation>;
