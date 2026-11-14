import { INTRO_MS, type IntroFrame, introFrame } from '@visor/brand/intro';
import { LAUNCH_BACKGROUND } from '@visor/brand/palette';

// The intro is CSS, so it plays from the first paint, before the app's scripts run. Its keyframes come
// from the timeline the CLI plays: a step wherever a frame differs from the one before. Sentinel
// shows whole from the first frame, and the eye lights and scans.
// Fine enough to land on every step of the eye's look.
const SAMPLE_MS = 5;
const FADE_MS = 200;

const frames = Array.from({ length: Math.floor(INTRO_MS / SAMPLE_MS) + 1 }, (_, step) => ({
  at: ((step * SAMPLE_MS) / INTRO_MS) * 100,
  frame: introFrame(step * SAMPLE_MS),
}));

const keyframes = (name: string, rule: (frame: IntroFrame) => string) => {
  const stops = frames.filter(
    ({ frame }, index) => index === 0 || rule(frame) !== rule(frames[index - 1]?.frame ?? frame),
  );

  return `@keyframes ${name}{${stops.map(({ at, frame }) => `${at.toFixed(3)}%{${rule(frame)}}`).join('')}}`;
};

const eye = ({ lit, eye: across }: IntroFrame) => `opacity:${lit ? 1 : 0};translate:${across}px`;

const shown = `@media (prefers-reduced-motion: no-preference){
.launch-intro{position:fixed;inset:0;z-index:200;display:grid;place-items:center;background:${LAUNCH_BACKGROUND};animation:launch-intro-out ${FADE_MS}ms ease-out ${INTRO_MS}ms forwards}
.launch-intro .sentinel-pupil{animation:launch-intro-eye ${INTRO_MS}ms step-end both}}`;

// Only an installed app or the desktop window launches, so only they play the intro; a tab just
// opens the page.
export const launchIntroCss = `.launch-intro{display:none}
@media (display-mode: standalone){${shown}}
@keyframes launch-intro-out{to{opacity:0;visibility:hidden}}
${keyframes('launch-intro-eye', eye)}`;

/**
 * The desktop window has no display mode of its own, but its preload has added `visorDesktop` by
 * the time the head runs, so this shows the intro there from the first paint too. The head can run
 * again on navigation; the intro has gone by then, and the guard keeps it to one sheet.
 */
export const launchIntroScript = `if (window.visorDesktop && !window.__visorLaunchIntro) {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(${JSON.stringify(shown)});
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  window.__visorLaunchIntro = sheet;
}`;
