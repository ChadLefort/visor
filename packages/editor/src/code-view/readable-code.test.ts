import { expect, test } from "bun:test";

import { codeSurfaces } from "@visor/shared/appearance/code-surfaces";
import {
  autoTheme,
  BUILT_IN_THEMES,
  contrast,
  mixHex,
  READABLE_CONTRAST,
  SYNTAX_THEMES,
} from "@visor/shared/appearance/themes";

import { loadHighlightTheme } from "./highlights";

const drawn = (color: string, under: string) =>
  mixHex(under, color.slice(0, 7), Number.parseInt(color.slice(7) || "ff", 16) / 255);

const readTheme = async ([id, , scheme]: (typeof SYNTAX_THEMES)[number]) => {
  const { style } = await loadHighlightTheme(id);

  const scopes = Object.entries(style.syntax ?? {}).flatMap(([scope, set]) => {
    const color = typeof set === "string" ? set : set.color;

    return color ? [[scope, color] as const] : [];
  });

  const surfaces = codeSurfaces(
    BUILT_IN_THEMES.find(({ syntax }) => syntax === id) ?? autoTheme(scheme),
  );

  return { foreground: style["editor.foreground"] ?? "", scopes, surfaces };
};

const unreadable = async (theme: (typeof SYNTAX_THEMES)[number]) => {
  const { foreground, scopes, surfaces } = await readTheme(theme);
  const colors = new Set([foreground, ...scopes.map(([, color]) => color)]);

  return Object.values(surfaces).flatMap((surface) =>
    [...colors].filter((color) => contrast(drawn(color, surface), surface) < READABLE_CONTRAST),
  ).length;
};

test("counts the code colors that are hard to read, over every background", async () => {
  const counts = await Promise.all(
    SYNTAX_THEMES.map(async (theme) => [theme[0], await unreadable(theme)] as const),
  );

  expect(Object.fromEntries(counts)).toEqual({
    "catppuccin-latte": 152,
    "catppuccin-mocha": 51,
    "dark-plus": 83,
    dracula: 37,
    "github-dark": 26,
    "github-light": 65,
    "gruvbox-dark-medium": 58,
    nord: 65,
    "one-dark-pro": 99,
    "one-light": 68,
    "rose-pine": 37,
    "solarized-light": 118,
    "tokyo-night": 61,
  });
});
