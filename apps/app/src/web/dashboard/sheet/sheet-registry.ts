import type { SheetSide } from './sheet-swipe';

type Sheet = { side: SheetSide; title: string; open: (from: number) => void };

// The side sheets on screen, so a swipe can open one. When two share a side, the first one wins.
const sheets: Sheet[] = [];

export const registerSheet = (sheet: Sheet) => {
  sheets.push(sheet);

  return () => {
    sheets.splice(sheets.indexOf(sheet), 1);
  };
};

export const sheetTitle = (side: SheetSide) => sheets.find((sheet) => sheet.side === side)?.title;

/**
 * Who hears a sheet open and close: its parent, but only when the parent controls it. Two sheets
 * can share a parent's state, like the Tickets sheets in the top bar and a focused conversation's
 * heading, and one opened on its own mustn't open the other underneath it.
 */
export const openReporter = (
  isOpen: boolean | undefined,
  onOpenChange?: (open: boolean) => void,
) => (isOpen === undefined ? undefined : onOpenChange);

const openSheets = new Set<() => void>();

/** Notes a sheet as open until the returned function runs. */
export const trackOpenSheet = (close: () => void) => {
  openSheets.add(close);

  return () => {
    openSheets.delete(close);
  };
};

/** Closes every open sheet, and says whether there were any. */
export const closeOpenSheets = () => {
  const closing = [...openSheets];

  for (const close of closing) close();

  return closing.length > 0;
};

/** Opens the sheet on `side`, its slide starting `from` pixels off its resting place. */
export const openSheet = (side: SheetSide, from: number) =>
  sheets.find((sheet) => sheet.side === side)?.open(from);
