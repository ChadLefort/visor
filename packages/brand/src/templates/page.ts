import { ONE_DARK } from '@visor/shared/appearance/themes';

import { WORDMARK } from '../wordmark';
import { FONT_FACE } from './fonts';

export const pageHtml = (style: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
${FONT_FACE}
html, body { margin: 0; }
${style}
</style>
</head>
<body>
${body}
</body>
</html>
`;

export const canvasCss = (
  { width, height }: { width: number; height: number },
  background: string,
) =>
  `body {
  position: relative;
  width: ${width}px;
  height: ${height}px;
  overflow: hidden;
  background: ${background};
  font-family: '${WORDMARK.font}';
}`;

const GRID = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24'%3E%3Crect x='11' y='11' width='2' height='2'/%3E%3C/svg%3E")`;

export const DOT_GRID_CSS = `body::before {
  content: '';
  position: absolute;
  inset: 0;
  background: ${ONE_DARK.borderSubtle};
  mask: ${GRID} repeat;
}`;

export const cursorCss = (color: string) => `.cursor {
  display: inline-block;
  width: 0.55em;
  height: 0.95em;
  margin-left: 0.08em;
  vertical-align: -0.1em;
  background: ${color};
}`;
