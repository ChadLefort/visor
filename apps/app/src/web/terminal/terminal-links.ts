import { webUrl } from '@visor/shared/wire';
import { type ILinkProvider, LinkDetector, OSC8LinkProvider, UrlRegexProvider } from 'ghostty-web';

type LinkTerminal = ConstructorParameters<typeof OSC8LinkProvider>[0] &
  ConstructorParameters<typeof UrlRegexProvider>[0];

// A provider's links, kept to http and https, opened as ghostty-web opens them: on a Ctrl or Cmd
// click, in a new tab with no opener.
const webOnly = (provider: ILinkProvider): ILinkProvider => ({
  provideLinks: (y, callback) =>
    provider.provideLinks(y, (links) => {
      const kept = (links ?? []).flatMap((link) => {
        const url = webUrl(link.text);

        if (!url) return [];

        return [
          {
            ...link,
            activate: (event: MouseEvent) => {
              if (event.ctrlKey || event.metaKey)
                window.open(url.href, '_blank', 'noopener,noreferrer');
            },
          },
        ];
      });

      callback(kept.length > 0 ? kept : undefined);
    }),
  dispose: () => provider.dispose?.(),
});

/**
 * Swaps the link detection ghostty-web's `open` set up for its own, OSC 8 hyperlinks and printed
 * URLs, opening only http and https. Its default providers open any scheme a program prints, like
 * a custom protocol handler's, and it has no way to remove them, so the private detector goes.
 */
export const openWebLinksOnly = (terminal: LinkTerminal) => {
  if (!Reflect.has(terminal, 'linkDetector'))
    throw new Error('ghostty-web changed; review openWebLinksOnly in terminal-links.ts.');

  const detector = new LinkDetector(terminal);

  detector.registerProvider(webOnly(new OSC8LinkProvider(terminal)));
  detector.registerProvider(webOnly(new UrlRegexProvider(terminal)));
  Reflect.set(terminal, 'linkDetector', detector);
};
