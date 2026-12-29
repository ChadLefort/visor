// oxlint-disable-next-line visor/comments -- the native frame's tests also read these cases
/**
 * What both frames must draw for an address, `prefix` then `fill` repeated `count` times. The web
 * draws with uqr and the native frame with Nayuki's generator, so these catch the two disagreeing on
 * the level, the mode or how text becomes bytes. Each shows the version, the mask and the SHA-256 of
 * the modules, and nothing for an address too long for a code. `android/tools/test-resources.ts`
 * writes them for its tests.
 */

export type QrCase = {
  name: string;
  prefix: string;
  fill?: string;
  count?: number;
  shows: { version: number; mask: number; digest: string } | undefined;
};

export const qrText = ({ prefix, fill = '', count = 0 }: QrCase) => prefix + fill.repeat(count);

export const QR_CASES: readonly QrCase[] = [
  {
    name: 'a short address',
    prefix: 'https://example.com',
    shows: {
      version: 2,
      mask: 1,
      digest: '93b806b398e97871698b7a997681492522147a0b49b0a0d3d84a3ade521fffad',
    },
  },
  {
    name: 'a link from a reply',
    prefix: 'https://www.home-assistant.io/docs/automation/',
    shows: {
      version: 4,
      mask: 2,
      digest: '3b8526502d467e4336b802a4fe070d6f7025923b10091fd1cb712fef52f49095',
    },
  },
  {
    name: 'a query string and a fragment',
    prefix: 'https://example.com/search?q=porch+lights&lang=en&page=2#results',
    shows: {
      version: 5,
      mask: 2,
      digest: 'b69e30fe7f64048211d029318cbc1af3df3f06145469e330b2ebacb54a5b780c',
    },
  },
  {
    name: 'non-ASCII in the path and query',
    prefix: 'https://exämple.com/café/日本語?ü=1&emoji=🌙',
    shows: {
      version: 4,
      mask: 3,
      digest: '176a5e739d3f2f94c98a4e994958c4875ba77f2bd62c957d59b826bdda393872',
    },
  },
  {
    name: 'an email address',
    prefix: 'mailto:owner@example.com',
    shows: {
      version: 2,
      mask: 2,
      digest: 'b45f7f2a55339cafb4c3dc5752f68073a24039acb58ce47fe182aee77c554fe7',
    },
  },
  {
    name: 'version 40 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 2310,
    shows: {
      version: 40,
      mask: 0,
      digest: '5cacc52b5163c1c551ad6fe07112810e7070db0bafe2cc196a255d8216cd3681',
    },
  },
  {
    name: 'one byte past version 40',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 2311,
    shows: undefined,
  },
];
