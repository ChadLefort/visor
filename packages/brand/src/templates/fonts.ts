/** The files a template loads, by the URL it loads them from, to their path in the repository. */
export const TEMPLATE_FONTS = {
  'fonts/jetbrains-mono.woff2': 'packages/ui/src/assets/fonts/jetbrains-mono.woff2',
};

/** JetBrains Mono, the app's own variable font, which every brand template sets its words in. */
export const FONT_FACE = `@font-face {
  font-family: 'JetBrains Mono';
  src: url('fonts/jetbrains-mono.woff2') format('woff2');
  font-weight: 100 800;
}`;
