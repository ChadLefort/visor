import { webUrl } from '@visor/shared/wire';

// oxlint-disable-next-line visor/comments -- the schemes ghostty-web opens by itself
/** ghostty-web would also open other schemes a program prints, like ssh:, in whatever app handles them. */
export const openWebLink = (link: string) => {
  const url = webUrl(link);

  if (url) window.open(url.href, '_blank', 'noopener,noreferrer');
};
