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

// The eye's look and the fade, each started `delay` in: a negative one carries on part way through.
const shown = (
  fadeDelay = `${INTRO_MS}ms`,
  eyeDelay = '',
) => `@media (prefers-reduced-motion: no-preference){
.launch-intro{position:fixed;inset:0;z-index:200;display:grid;place-items:center;background:var(--panel,${LAUNCH_BACKGROUND});animation:launch-intro-out ${FADE_MS}ms ease-out ${fadeDelay} forwards}
.launch-intro .sentinel-pupil{animation:launch-intro-eye ${INTRO_MS}ms step-end${eyeDelay ? ` ${eyeDelay}` : ''} both}}`;

/** The eye's look, a step wherever the timeline changes; the desktop window's launch page plays it too. */
export const introEyeKeyframes = (name: string) => keyframes(name, eye);

// Only an installed app or the desktop window launches, so only they play the intro; a tab just
// opens the page.
export const launchIntroCss = `.launch-intro{display:none}
@media (display-mode: standalone){${shown()}}
@keyframes launch-intro-out{to{opacity:0;visibility:hidden}}
${introEyeKeyframes('launch-intro-eye')}`;

/**
 * The desktop window has no display mode of its own, but its preload has added `visorDesktop` by
 * the time the head runs, so this shows the intro there from the first paint too. The window plays
 * the intro on its own launch page while the backend starts, and its preload says when that began
 * (`__visorLaunchShown`), so the page carries on from there, or shows none once it has played. Only
 * the page the window launched with gets that time, so another instance's page, opened by a switch,
 * plays no intro. Neither does a page framed in the installed app, since that's a switch too.
 *
 * After a switch, the loading screen hides Sentinel (`data-quiet-start`) and shows only the theme.
 * The window's own page counts as a switch back once it has loaded in this window before. The head
 * can run again on navigation; the guard keeps it to one sheet.
 */
/** Whether this page was switched to, or back to, as `launchIntroScript` marked it. */
export const switchedHere = () => document.documentElement.hasAttribute('data-quiet-start');

export const launchIntroScript = `if (!window.__visorLaunchIntro) {
  window.__visorLaunchIntro = true;
  const started = window.__visorLaunchShown;
  const elapsed = typeof started === 'number' ? Math.max(0, Date.now() - started) : ${INTRO_MS};
  const framed = window !== window.top;
  let returned = false;
  try {
    returned = sessionStorage.getItem('visor:loaded') === '1';
    sessionStorage.setItem('visor:loaded', '1');
  } catch {}
  if (framed || (window.visorDesktop && (typeof started !== 'number' || returned)))
    document.documentElement.dataset.quietStart = '';
  let css = '';
  if (framed) css = '.launch-intro{display:none!important}';
  else if (window.visorDesktop && elapsed < ${INTRO_MS})
    css = ${JSON.stringify(shown('FADE_DELAY', 'EYE_DELAY'))}
      .replace('FADE_DELAY', (${INTRO_MS} - elapsed) + 'ms').replace('EYE_DELAY', -elapsed + 'ms');
  if (css) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
}`;
