import { mixHex, readablePalette } from "./themes";
import type { Theme } from "./themes";

const LINE_TINT = { dark: 0.2, light: 0.12 };
const WORD_TINT = 0.28;
const SELECTED_TINT = 0.25;

export const codeSurfaces = (theme: Pick<Theme, "palette" | "scheme">) => {
  const { bg, panel, panelDark, green, red, orange } = readablePalette(theme);
  const added = mixHex(panel, green, LINE_TINT[theme.scheme]);
  const removed = mixHex(panel, red, LINE_TINT[theme.scheme]);

  return {
    bg,
    panel,
    panelDark,
    added,
    removed,
    addedWord: mixHex(added, green, WORD_TINT),
    removedWord: mixHex(removed, red, WORD_TINT),
    selected: mixHex(panel, orange, SELECTED_TINT),
  };
};
