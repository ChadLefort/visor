/**
 * What both frames' QR encoders must make. `QR_CASES` are addresses, each `prefix` then `fill`
 * repeated `count` times: a few real ones, and at every version the longest it holds and one byte
 * more. Each shows the version, the mask and the SHA-256 of the modules as `describeQr` writes them,
 * taken from an independent encoder, Nayuki's QR Code generator (`qrcodegen` on PyPI, byte mode,
 * level M, `boostecl=False`), not from either frame's; an address too long for version 40 shows
 * none. `QR_SPEC` holds ISO/IEC 18004's own values. `android/tools/generate.ts` writes both as
 * Kotlin for the native encoder's JVM tests.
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
    name: 'version 1 full',
    prefix: 'https://a.co/',
    fill: 'x',
    count: 1,
    shows: {
      version: 1,
      mask: 2,
      digest: '580d4a804146108b03b5d783929a27763da7ade09f90ec386bf049f45fd20b0d',
    },
  },
  {
    name: 'one byte past version 1',
    prefix: 'https://a.co/',
    fill: 'y',
    count: 2,
    shows: {
      version: 2,
      mask: 6,
      digest: 'e374051b706ecf2bf0e7ec220f34df305ee05a7c82abbd4d38c215cd475ee537',
    },
  },
  {
    name: 'version 2 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 5,
    shows: {
      version: 2,
      mask: 2,
      digest: '89ada24c64b5f8e88b7f36b9ca867f33676aed7a0cc24ed9e9c7705ffd72af78',
    },
  },
  {
    name: 'one byte past version 2',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 6,
    shows: {
      version: 3,
      mask: 0,
      digest: '6b9e4fb931bff57e54aeb06b77a107e4d16750c5149b661116c1d0042ef48dd4',
    },
  },
  {
    name: 'version 3 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 21,
    shows: {
      version: 3,
      mask: 3,
      digest: '88007da9c1aa80dbcaf2788b0d24ad686dbb84bafafcdff02df95251fe1a89fd',
    },
  },
  {
    name: 'one byte past version 3',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 22,
    shows: {
      version: 4,
      mask: 2,
      digest: '77420aff1641553257435bf37cfbd96406b9e9c4e9f022de0fafb51ff957a7bb',
    },
  },
  {
    name: 'version 4 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 41,
    shows: {
      version: 4,
      mask: 0,
      digest: 'b52dc98db1a6e29361d987284180047be032e7a4398b6224bd425e1cf50c39e1',
    },
  },
  {
    name: 'one byte past version 4',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 42,
    shows: {
      version: 5,
      mask: 2,
      digest: 'bbff477ba2d839c29e24ce9fbbecfaab4580b57afc036fd766d44fa33002f34c',
    },
  },
  {
    name: 'version 5 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 63,
    shows: {
      version: 5,
      mask: 3,
      digest: '2823d9076d7274394c51b3a06a0a803fa734796fc03ed3244af36f7d03ccfd29',
    },
  },
  {
    name: 'one byte past version 5',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 64,
    shows: {
      version: 6,
      mask: 7,
      digest: '81386c902026a0a2076ba8ef22a8e11e1d554a4e9fc8abed8f89aca8159bfe39',
    },
  },
  {
    name: 'version 6 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 85,
    shows: {
      version: 6,
      mask: 3,
      digest: '3d14328922f3d3f38b7078d7228d07c4de8fcefeef6961d7cd50fa08bed3b028',
    },
  },
  {
    name: 'one byte past version 6',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 86,
    shows: {
      version: 7,
      mask: 1,
      digest: 'e2a362a0a40c8e5d8393729487499ae6c4cd0d1a295e473131485ef781dcf811',
    },
  },
  {
    name: 'version 7 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 101,
    shows: {
      version: 7,
      mask: 0,
      digest: 'b2e5a8641fc82148fd30a091a5c211ddbfdc235bf98ec15b2b4946975f009e16',
    },
  },
  {
    name: 'one byte past version 7',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 102,
    shows: {
      version: 8,
      mask: 1,
      digest: '824cf3806fd41c00d9f4a2e7b729ec22d36f4fb295267b0c2a0680364501be1f',
    },
  },
  {
    name: 'version 8 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 131,
    shows: {
      version: 8,
      mask: 0,
      digest: '7ce7aed46b41c9f8199383d251d3df6c28c610c206b72f20ce72a78d5e520e5b',
    },
  },
  {
    name: 'one byte past version 8',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 132,
    shows: {
      version: 9,
      mask: 1,
      digest: 'f41cc8ba6df34a5f36d903dd3bfbf90b49650d348ba99cc4c8576414d7867602',
    },
  },
  {
    name: 'version 9 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 159,
    shows: {
      version: 9,
      mask: 0,
      digest: '1a0f91bb9b041f23d586cc0cecc32b7371683b43246d4c0a82545df46a3ca506',
    },
  },
  {
    name: 'one byte past version 9',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 160,
    shows: {
      version: 10,
      mask: 1,
      digest: 'f5914a9d49593700e005f680d353322703464408a8ea6c400802ffc91529b388',
    },
  },
  {
    name: 'version 10 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 192,
    shows: {
      version: 10,
      mask: 0,
      digest: '64fab2f7202c112ef93f41c78695469f944e4ffd9dc9402445dfb819be1f2599',
    },
  },
  {
    name: 'one byte past version 10',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 193,
    shows: {
      version: 11,
      mask: 2,
      digest: '06528cab8bd1856214af63022d0da1bfe4aa3c77e533ef1d957544ba59dadd52',
    },
  },
  {
    name: 'version 11 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 230,
    shows: {
      version: 11,
      mask: 2,
      digest: 'db15a621a1d74d49ab0ca9c61ce0c2113d73c219e41e8b2330cf26aedc7ca8a3',
    },
  },
  {
    name: 'one byte past version 11',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 231,
    shows: {
      version: 12,
      mask: 1,
      digest: '043b35e1c854a573a6905f69b37aa5595c34da240bbb9b9c7dd0f4bab39320e4',
    },
  },
  {
    name: 'version 12 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 266,
    shows: {
      version: 12,
      mask: 0,
      digest: '348c87970678da9a8b93dd6812f481063e607d572e714bfede42f110971b096f',
    },
  },
  {
    name: 'one byte past version 12',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 267,
    shows: {
      version: 13,
      mask: 1,
      digest: '85f5c0e23e154aad412129db1bc630605f587690b37f23d4223d025760581799',
    },
  },
  {
    name: 'version 13 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 310,
    shows: {
      version: 13,
      mask: 0,
      digest: 'd29b1ffbdf8aa9ac533837290b349bd6e5bcd47708e45f682c5de7893075202a',
    },
  },
  {
    name: 'one byte past version 13',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 311,
    shows: {
      version: 14,
      mask: 2,
      digest: 'fdfa26427e43c883becfd765116608e3f7880ae3e85b85a8809357d017026e51',
    },
  },
  {
    name: 'version 14 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 341,
    shows: {
      version: 14,
      mask: 0,
      digest: 'd80293f60341e4aaf31600c3bcfafec6877574be05f8461e659a464537b78b55',
    },
  },
  {
    name: 'one byte past version 14',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 342,
    shows: {
      version: 15,
      mask: 2,
      digest: 'e58bb87ad2766113e07be62bc82fc1bd64bc1e036c1a4e40653dd6b39d646508',
    },
  },
  {
    name: 'version 15 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 391,
    shows: {
      version: 15,
      mask: 0,
      digest: '07c44ae3f8939605b04e423193b7c57fc353cb24ce6bdc30ea4bd963d1782873',
    },
  },
  {
    name: 'one byte past version 15',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 392,
    shows: {
      version: 16,
      mask: 2,
      digest: 'fd5da782ffd9bf43d2f6b2b01ebdb4ecad5d0da2a60e9ccdf13c131ede7c7d84',
    },
  },
  {
    name: 'version 16 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 429,
    shows: {
      version: 16,
      mask: 0,
      digest: '663860a2761b32e2fe4fa3b87634d49491d42a1ed54ef955c5cee7d862d59f8b',
    },
  },
  {
    name: 'one byte past version 16',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 430,
    shows: {
      version: 17,
      mask: 2,
      digest: '4b977578102d43876e2cacc4226ab544245097f12b4522edd7f3433d2084def4',
    },
  },
  {
    name: 'version 17 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 483,
    shows: {
      version: 17,
      mask: 0,
      digest: 'f1cb8bcd3ceb116899405007e5734a4b094d6b58b40ffeda224f3542069fbff4',
    },
  },
  {
    name: 'one byte past version 17',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 484,
    shows: {
      version: 18,
      mask: 2,
      digest: 'cb580ae895971e9024a8b2bccdf981f024cfaf73305a937324d83ccfea0f3a99',
    },
  },
  {
    name: 'version 18 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 539,
    shows: {
      version: 18,
      mask: 0,
      digest: 'e32f0abd36820bfce91f8873c358f985c08007d90c91181f83fcccaa4277b295',
    },
  },
  {
    name: 'one byte past version 18',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 540,
    shows: {
      version: 19,
      mask: 2,
      digest: 'e1ff6659b9c424633bf129621e4dd4e7287616b4a627c6d45b81d4d44264819b',
    },
  },
  {
    name: 'version 19 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 603,
    shows: {
      version: 19,
      mask: 0,
      digest: '92e65fd570ba9e5ceebdca02b16d5966999bf2867a6a88ce8464ba88bd3d2586',
    },
  },
  {
    name: 'one byte past version 19',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 604,
    shows: {
      version: 20,
      mask: 2,
      digest: '414dec767df290f84cf5a9e021c25c81f7f577a1af6266194f0c7fd62aed7d04',
    },
  },
  {
    name: 'version 20 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 645,
    shows: {
      version: 20,
      mask: 0,
      digest: '2aa0131d6e6c4dcc872640efac91ea84ba4bf1207dd0af73c58f7830d0b1e894',
    },
  },
  {
    name: 'one byte past version 20',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 646,
    shows: {
      version: 21,
      mask: 1,
      digest: '3bd0d74f62ce77bd385828966b9528ed00353752723aed00687ef60946c10a95',
    },
  },
  {
    name: 'version 21 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 690,
    shows: {
      version: 21,
      mask: 0,
      digest: 'a149aef0e951a346e6061c1001e6331ff7086fc9cbedafc4eb7c774341fb74f1',
    },
  },
  {
    name: 'one byte past version 21',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 691,
    shows: {
      version: 22,
      mask: 4,
      digest: '14c34e965fc22eaa2372788e0c4a0a201f253d44e1b8162cc428e9579a290d62',
    },
  },
  {
    name: 'version 22 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 758,
    shows: {
      version: 22,
      mask: 0,
      digest: 'a0697e82eaeb6ad1075cd7b13a734e87b0672f126a2d14b606f56cdbd28a033b',
    },
  },
  {
    name: 'one byte past version 22',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 759,
    shows: {
      version: 23,
      mask: 4,
      digest: 'f1d57a6c77afce7121989ce09b63ef05c33322ac697fa12d80ad4c364168530a',
    },
  },
  {
    name: 'version 23 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 836,
    shows: {
      version: 23,
      mask: 0,
      digest: '1498f8ff9ab545cbc8e7b8bcd9c1b9f41e8d95ecffe8d6e992de09ea3b69e3de',
    },
  },
  {
    name: 'one byte past version 23',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 837,
    shows: {
      version: 24,
      mask: 4,
      digest: 'f4efd00ab45bc872498e522c76b1bd81c5cae765e9cb748139c5d4f932411d83',
    },
  },
  {
    name: 'version 24 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 890,
    shows: {
      version: 24,
      mask: 0,
      digest: '1d2905a6f762510656a8bdfaec9c4ffe4bd33e83dc9b999626c1c49d910209a9',
    },
  },
  {
    name: 'one byte past version 24',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 891,
    shows: {
      version: 25,
      mask: 4,
      digest: 'a72c864cb28b8a4fde45e7122de173f78752ff22bee1a2842ce8cac42b8d3484',
    },
  },
  {
    name: 'version 25 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 976,
    shows: {
      version: 25,
      mask: 0,
      digest: 'bd41ab6d9e013ed649079e2daafaae1750ddc40dd4fffd4accba7fe8160186b8',
    },
  },
  {
    name: 'one byte past version 25',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 977,
    shows: {
      version: 26,
      mask: 1,
      digest: 'e3e3f51a92ee5a20fa953ec1c5f5c82e1f0500a73cc31bd9cadcf21add830eeb',
    },
  },
  {
    name: 'version 26 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 1038,
    shows: {
      version: 26,
      mask: 0,
      digest: '6c586b5cdd2d4752d6cc961eacd6882b380d0177b3b6d4cd3a146bc85ad6642d',
    },
  },
  {
    name: 'one byte past version 26',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 1039,
    shows: {
      version: 27,
      mask: 4,
      digest: '1882210325b0b705f610b94eddd94840c252cb7bb036299a9a4191337d4de031',
    },
  },
  {
    name: 'version 27 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 1104,
    shows: {
      version: 27,
      mask: 0,
      digest: 'b0e7d26a981fb35c1a68ddc7027021004c1498b08971f647aa0d62a0c73ce51e',
    },
  },
  {
    name: 'one byte past version 27',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 1105,
    shows: {
      version: 28,
      mask: 2,
      digest: '2c1d01b1d0d506d48d957d7d75cb8ade6ba83d5f5d904757a58cce0cfda5f71d',
    },
  },
  {
    name: 'version 28 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 1169,
    shows: {
      version: 28,
      mask: 0,
      digest: '8d3f66aad0caea5541be9954822d3827135cf9211bf928df6196c96c6633ff8e',
    },
  },
  {
    name: 'one byte past version 28',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 1170,
    shows: {
      version: 29,
      mask: 2,
      digest: '3586e39cba7f01f26e34cd081592254961911984faae5483d866928843f93bb9',
    },
  },
  {
    name: 'version 29 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 1243,
    shows: {
      version: 29,
      mask: 0,
      digest: '97e4269deb547e34a6c926018a227bb4f21d5cf55f2c21193369ef5040029947',
    },
  },
  {
    name: 'one byte past version 29',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 1244,
    shows: {
      version: 30,
      mask: 1,
      digest: '37db3c8747ba516660601253c3e720422072c4c68143bbb7154dbfc272388f42',
    },
  },
  {
    name: 'version 30 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 1349,
    shows: {
      version: 30,
      mask: 0,
      digest: 'e1f6b5cb4fcaf2567944fdefe9a40e1347b078dab785f20ec7fd6ba61b927627',
    },
  },
  {
    name: 'one byte past version 30',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 1350,
    shows: {
      version: 31,
      mask: 0,
      digest: 'b0b7c10283507f29916078a7b797e08caecf72c07a8914cf408cd29ad819c20a',
    },
  },
  {
    name: 'version 31 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 1431,
    shows: {
      version: 31,
      mask: 0,
      digest: '6b4ee19198be6f8def5b6ccb2e3cd689facb4f939795359348a99ad397964aad',
    },
  },
  {
    name: 'one byte past version 31',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 1432,
    shows: {
      version: 32,
      mask: 2,
      digest: '026be1c3b55858faa8caf45ca4ff834a62e2234c938d415bf14248b2a442657d',
    },
  },
  {
    name: 'version 32 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 1517,
    shows: {
      version: 32,
      mask: 0,
      digest: 'e5a57cbccd0cd24f7e19c9541eb46d32e5fec6de8afa30733dc75d4c4ba8ff70',
    },
  },
  {
    name: 'one byte past version 32',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 1518,
    shows: {
      version: 33,
      mask: 1,
      digest: 'e09aebb64c16b35267b8db87f33a71e2f9bc7bd155fdba82324b4127ce1c8c23',
    },
  },
  {
    name: 'version 33 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 1607,
    shows: {
      version: 33,
      mask: 0,
      digest: '4acad66af891963fe9df89208166c0e73a373524cd8116506f9661cd3b64a492',
    },
  },
  {
    name: 'one byte past version 33',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 1608,
    shows: {
      version: 34,
      mask: 2,
      digest: '48cd2caa2e274c2bc6e7e2eb205838fde26a11eb90fb190cff17d261adcecef8',
    },
  },
  {
    name: 'version 34 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 1701,
    shows: {
      version: 34,
      mask: 0,
      digest: '309f7a2863ffc4f2af1ba4ee032fb8f18b9b33e4fdb7a6b50e228e6fdb417c68',
    },
  },
  {
    name: 'one byte past version 34',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 1702,
    shows: {
      version: 35,
      mask: 1,
      digest: '4a4521e02fe1b8cca56dd5ca362bad8ca76f35aadb891efdbc560196599d286c',
    },
  },
  {
    name: 'version 35 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 1788,
    shows: {
      version: 35,
      mask: 0,
      digest: '33767003f2fa75bf9134591b2766c1a24b95c8ff44e67d3f419c133c99e6656d',
    },
  },
  {
    name: 'one byte past version 35',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 1789,
    shows: {
      version: 36,
      mask: 1,
      digest: '8f9651db8bdc34fa629ed491b4fe0a82a449fe27062bb05592d5efa5da89c245',
    },
  },
  {
    name: 'version 36 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 1890,
    shows: {
      version: 36,
      mask: 0,
      digest: '98d9011529698f37e635159fcfe8faf43cca134f8345ce4784a6348386e8d203',
    },
  },
  {
    name: 'one byte past version 36',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 1891,
    shows: {
      version: 37,
      mask: 1,
      digest: 'b51ae37c05322497340380fe4a8251d688d459a78a74932c9928463245e0d0c5',
    },
  },
  {
    name: 'version 37 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 1968,
    shows: {
      version: 37,
      mask: 0,
      digest: 'c22e4bb6d9170921889b828b174791c885c50e6b143175599cbb5176e571cad0',
    },
  },
  {
    name: 'one byte past version 37',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 1969,
    shows: {
      version: 38,
      mask: 1,
      digest: 'd11d016b285fb2e6e4b08608ac6978cb4bba72f5c0e53995e6215f6d78930403',
    },
  },
  {
    name: 'version 38 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 2078,
    shows: {
      version: 38,
      mask: 0,
      digest: '012747abafcbd88dfba65df23eec8bcd6ad6873b612dbd883c1064450080f949',
    },
  },
  {
    name: 'one byte past version 38',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 2079,
    shows: {
      version: 39,
      mask: 1,
      digest: '6ae9a2acce56c004020e2359e858d2ec011aa150bccd02b4a798e7fccfad4144',
    },
  },
  {
    name: 'version 39 full',
    prefix: 'https://example.com/?',
    fill: 'x',
    count: 2192,
    shows: {
      version: 39,
      mask: 0,
      digest: '58845e1db7fc66321ca691d8910d1ac9ea54ff2962dc4c7ce6f3b561cb1f5213',
    },
  },
  {
    name: 'one byte past version 39',
    prefix: 'https://example.com/?',
    fill: 'y',
    count: 2193,
    shows: {
      version: 40,
      mask: 1,
      digest: 'd223ec63b48cbc96a71531eda421cfef3489a20816e12ff7d0b94bd9f1c21fd1',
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

export const QR_SPEC = {
  /** Data codewords and the error correction codewords for them: Annex I's 1-M example, and 1-Q's. */
  errorCorrection: [
    {
      data: [
        0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec,
        0x11,
      ],
      ecc: [0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55],
    },
    {
      data: [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236],
      ecc: [168, 72, 22, 82, 217, 54, 156, 0, 46, 15, 180, 122, 16],
    },
  ],
  /** Level M's format bits for masks 0 to 7, Table C.1. */
  format: [
    '101010000010010',
    '101000100100101',
    '101111001111100',
    '101101101001011',
    '100010111111001',
    '100000011001110',
    '100111110010111',
    '100101010100000',
  ],
  /** The version bits from version 7 to 40, Table D.1, in hex. */
  version:
    '07C94 085BC 09A99 0A4D3 0BBF6 0C762 0D847 0E60D 0F928 10B78 1145D 12A17 13532 149A6 15683 168C9 177EC 18EC4 191E1 1AFAB 1B08E 1CC1A 1D33F 1ED75 1F250 209D5 216F0 228BA 2379F 24B0B 2542E 26A64 27541 28C69',
  /** Bytes each version holds at level M, from 1 to 40, Table 7. */
  capacity: [
    14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450, 504, 560, 624, 666,
    711, 779, 857, 911, 997, 1059, 1125, 1190, 1264, 1370, 1452, 1538, 1628, 1722, 1809, 1911, 1989,
    2099, 2213, 2331,
  ],
  /** Alignment pattern centers for some versions, Annex E. */
  alignment: [
    [2, [6, 18]],
    [7, [6, 22, 38]],
    [14, [6, 26, 46, 66]],
    [21, [6, 28, 50, 72, 94]],
    [32, [6, 34, 60, 86, 112, 138]],
    [36, [6, 24, 50, 76, 102, 128, 154]],
    [40, [6, 30, 58, 86, 114, 142, 170]],
  ],
} as const;
