// oxlint-disable-next-line visor/comments -- browsers read a backslash in a URL as a slash
/**
 * A page on this app's own origin: a path a browser can't read as another host, since it doesn't
 * start `//` and holds no backslash, which browsers read as a slash, or control character.
 */
export const APP_PAGE = /^\/(?!\/)[^\\\p{Cc}]{0,4094}$/u;

export const isAppPage = (value: string) => APP_PAGE.test(value);
