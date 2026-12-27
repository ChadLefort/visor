import type { DotField } from '@visor/brand/dither/dot-paths';
import { GLOW_DOT } from '@visor/brand/dither/glow';
import { sentinelInks } from '@visor/brand/dither/inks';
import loose from '@visor/brand/dither/loose-dots.json';
import { STILL_EYE_CELLS } from '@visor/brand/dither/still-eye';
import still from '@visor/brand/dither/still-eye.json';
import { INTRO_MS, SCAN, SCAN_MS } from '@visor/brand/intro';
import { STARTUP_MARK_SIZE } from '@visor/brand/mascot';
import { channels } from '@visor/shared/appearance/themes';
import { objectKeys } from '@visor/shared/object-keys';

import { introEyeKeyframes } from '~/web/pwa/launch-intro';

import type { LaunchColors } from './launch-colors-schema';

const eye = (colors: LaunchColors) => {
  const inks = sentinelInks({
    page: channels(colors.background),
    text: channels(colors.text),
    dim: channels(colors.dim),
    accent: channels(colors.accent),
  });

  const { ball, lens, pupil } = still;

  const rows = (paths: Partial<Record<keyof typeof inks, string>>) =>
    objectKeys(paths)
      .map((ink) => `<path stroke="rgb(${inks[ink].join()})" d="${paths[ink]}"/>`)
      .join('');

  const middle = STILL_EYE_CELLS / 2;

  return `<svg class="eye" viewBox="0 -0.5 ${STILL_EYE_CELLS} ${STILL_EYE_CELLS}" width="${STARTUP_MARK_SIZE}" height="${STARTUP_MARK_SIZE}" shape-rendering="crispEdges"><defs><clipPath id="lens"><circle cx="${middle}" cy="${middle - 0.5}" r="${lens.across}"/></clipPath></defs>${rows(ball)}${rows({ shade: lens.d })}<g clip-path="url(#lens)"><g class="pupil">${rows(pupil)}</g></g></svg>`;
};

type Dots = Pick<DotField, 'columns' | 'rows'> & {
  name: string;
  paths: { ink: string; strength: number; d: string }[];
  colors: LaunchColors;
};

const dots = ({ name, columns, rows, paths, colors }: Dots) => {
  const drawn = paths.map(
    ({ ink, strength, d }) =>
      `<path stroke="${ink === 'dim' ? colors.dim : colors.accent}" stroke-opacity="${strength}" d="${d}"/>`,
  );

  return `<svg class="${name}" viewBox="0 -0.5 ${columns} ${rows}" width="${columns * GLOW_DOT}" height="${rows * GLOW_DOT}" shape-rendering="crispEdges">${drawn.join('')}</svg>`;
};

const scanKeyframes = `@keyframes launch-scan{${SCAN.map(
  (across, step) => `${((step / SCAN.length) * 100).toFixed(3)}%{translate:${across}px}`,
).join('')}}`;

export const splashStyle = `.dots,.eye,.glow{display:block;fill:none}
.dots{position:fixed;top:0;left:0}
.splash{position:relative}
.eye{position:relative}
.glow{position:absolute;bottom:-${still.halo.below}px;left:50%;translate:-50%}
@media (prefers-reduced-motion: no-preference){
.pupil{animation:launch-eye ${INTRO_MS}ms step-end both,launch-scan ${SCAN_MS}ms step-end ${INTRO_MS}ms infinite}}
${introEyeKeyframes('launch-eye')}
${scanKeyframes}`;

const style = (colors: LaunchColors) =>
  `:root{--text:${colors.text}}
html,body{margin:0;height:100%;background:${colors.background};color-scheme:dark}
body{display:grid;place-items:center;overflow:hidden;app-region:drag;--electrobun-app-region:drag}
${splashStyle}`;

export const splash = (colors: LaunchColors) =>
  `${colors.dots ? dots({ name: 'dots', ...loose, colors }) : ''}<div class="splash">${colors.dots ? dots({ name: 'glow', ...still.halo, colors }) : ''}${eye(colors)}</div>`;

export const launchPage = (colors: LaunchColors) =>
  `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Visor</title><style>${style(colors)}</style></head><body>${splash(colors)}</body></html>`;
