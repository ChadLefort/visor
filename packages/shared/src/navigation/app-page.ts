// oxlint-disable-next-line visor/comments -- a path no browser reads as another host: no `//` at the start, control character or backslash, which browsers read as a slash
export const APP_PAGE = /^\/(?!\/)[^\\\p{Cc}]{0,4094}$/u;

export const isAppPage = (value: string) => APP_PAGE.test(value);
