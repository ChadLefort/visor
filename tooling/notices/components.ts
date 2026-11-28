// What the downloads carry beyond npm packages: runtimes, native helpers, fonts, skills, art and the
// Android app's libraries. None has a lockfile, so each is declared here with where its licence text
// lives, and each declaration is checked against the files that pin its version.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import release from '../../apps/app/desktop/release.json';
import { VOICES } from '../../apps/app/src/server/speech/voices';
import { copyrightLines, type Flag, type Licensed, type Text } from './licenses';

/** A licensed thing a download carries, with where it applies and anything the reader should know. */
export type Entry = Licensed & { note?: string; platforms?: string[]; whole?: boolean };

/** Something a download fetches on its owner's machine the first time it's used; never shipped. */
export type Fetched = { name: string; source: string; license: string; flags: Flag[] };

// Texts kept in tooling/notices/texts, each from its upstream at the pinned version:
// Bun-LICENSE.md   https://github.com/oven-sh/bun/blob/bun-v1.4.4/LICENSE.md
// CEF-LICENSE.txt  https://github.com/chromiumembedded/cef/blob/master/LICENSE.txt
// Apache-2.0.txt   https://www.apache.org/licenses/LICENSE-2.0.txt
// OkHttp-PublicSuffix-NOTICE.txt   okhttp3/internal/publicsuffix/NOTICE in okhttp-4.12.0.jar
// Pi-MIT.txt       https://github.com/earendil-works/pi (its packages ship without it)
// LobeIcons-MIT.txt   https://github.com/lobehub/lobe-icons/blob/master/LICENSE
// Ghostty-MIT.txt  LICENSE-GHOSTTY in @opentui/core, which links the same libghostty-vt
// whisper.cpp-MIT.txt   the MIT licence with whisper.cpp's copyright line, as its release xcframework ships no text
// SentryCocoa-MIT.txt   LICENSE.md in the sentry-cocoa package at its pinned version
const TEXTS = 'tooling/notices/texts';

/** Electrobun's release and the CEF it bundles, which its npm bootstrap doesn't record. */
const ELECTROBUN = { version: '2.0.6', cef: '156.0.7' };

const FONTS = 'packages/ui/src/assets/fonts';

const text = (root: string, path: string): Text => ({
  file: path.split('/').at(-1) ?? path,
  text: readFileSync(join(root, path), 'utf8').replace(/\r\n?/g, '\n').trim(),
});

const flag = (kind: Flag['kind'], why: string): Flag => ({ kind, why });

type Declared = Omit<Entry, 'chosen' | 'texts' | 'notices' | 'flags' | 'copyright'> & {
  chosen?: string;
  copyright?: string[];
  texts?: string[];
  notices?: string[];
  flags?: Flag[];
};

const declare = (root: string, item: Declared): Entry => {
  const texts = (item.texts ?? []).map((path) => text(root, path));

  return {
    ...item,
    chosen: item.chosen ?? item.license,
    copyright: item.copyright ?? copyrightLines(texts),
    texts,
    notices: (item.notices ?? []).map((path) => text(root, path)),
    flags: item.flags ?? [],
  };
};

const json = (root: string, path: string) =>
  JSON.parse(readFileSync(join(root, path), 'utf8')) as Record<string, unknown>;

/** The Bun every download runs on: the desktop app ships it, and the CLI is compiled into it. */
export const bunRuntime = (root: string) => {
  const engines = json(root, 'package.json').engines as { bun: string };
  const version = /\d+\.\d+\.\d+/.exec(engines.bun)?.[0] ?? engines.bun;

  return declare(root, {
    name: 'Bun',
    version,
    license: 'MIT AND LGPL-2.0-only AND LGPL-2.1-only',
    // Bun's licence names no copyright holder.
    copyright: ['oven-sh/bun contributors'],
    texts: [`${TEXTS}/Bun-LICENSE.md`],
    note: `The Bun that builds the release, ${version} or later. It statically links JavaScriptCore and WebKit (LGPL-2) and tinycc (LGPL-2.1), and the libraries its licence lists.`,
    flags: [
      flag(
        'copyleft',
        'Bun statically links JavaScriptCore (LGPL-2) and tinycc (LGPL-2.1). Bun publishes its WebKit fork and how to relink at https://github.com/oven-sh/webkit, which a binary download must point at.',
      ),
    ],
  });
};

/** Electrobun's runtime and the Chromium Embedded Framework it bundles. */
const desktopRuntime = (root: string) => {
  const installed = String(json(root, 'node_modules/electrobun/package.json').version);

  if (installed !== ELECTROBUN.version)
    throw new Error(
      `Electrobun is ${installed}: check the CEF it bundles and update ELECTROBUN in tooling/notices/components.ts.`,
    );

  return [
    declare(root, {
      name: 'Electrobun',
      version: ELECTROBUN.version,
      license: 'MIT',
      texts: ['node_modules/electrobun/LICENSE'],
      note: 'The launcher, libNativeWrapper, libElectrobunCore, libasar, process helpers, bspatch, zig-zstd, main.js and the preload scripts.',
      flags: [
        flag(
          'no-text',
          "Electrobun's bspatch and zig-zstd helpers carry bsdiff (BSD-2-Clause) and Zstandard (BSD-3-Clause OR GPL-2.0); Electrobun's release ships no notices for them.",
        ),
      ],
    }),
    declare(root, {
      name: 'Chromium Embedded Framework',
      version: ELECTROBUN.cef,
      license: 'BSD-3-Clause',
      texts: [`${TEXTS}/CEF-LICENSE.txt`],
      note: 'The inline browser pane, bundled by Electrobun. Chromium and its own third-party code come with it; their notices are the CEF distribution’s CREDITS.html, which Electrobun leaves out.',
      flags: [
        flag(
          'no-text',
          "Chromium's credits (hundreds of licences, some LGPL and MPL) aren't in the app; CEF builds them into chrome://credits, but the app doesn't carry them as a file.",
        ),
      ],
    }),
  ];
};

// Read from the stage's pin rather than imported, as the stage's module reaches the app's server code.
const AGENT_DESKTOP_PIN = 'apps/app/desktop/agent-desktop.ts';

const agentDesktop = (root: string) => {
  const pin = readFileSync(join(root, AGENT_DESKTOP_PIN), 'utf8');
  const version = /const AGENT_DESKTOP = \{\s*version: '([^']+)'/.exec(pin)?.[1];

  if (!version) throw new Error(`${AGENT_DESKTOP_PIN} no longer pins agent-desktop's version.`);

  return declare(root, {
    name: 'agent-desktop',
    version,
    license: 'Apache-2.0',
    // The release and its Apache text name no copyright holder; the project is Vercel Labs'.
    copyright: ['vercel-labs/agent-desktop contributors'],
    texts: [`${TEXTS}/Apache-2.0.txt`],
    platforms: ['darwin-arm64'],
    note: 'The binary from https://github.com/vercel-labs/agent-desktop releases, in the app’s bin folder.',
    flags: [
      flag(
        'no-text',
        "agent-desktop's release archive carries only its binaries: the Rust crates compiled into it aren't listed.",
      ),
    ],
  });
};

const FONT_NAMES: Record<string, { name: string; license: string; flags?: Flag[] }> = {
  'JetBrainsMono-OFL.txt': { name: 'JetBrains Mono', license: 'OFL-1.1' },
  'Roboto-OFL.txt': { name: 'Roboto', license: 'OFL-1.1' },
  'NerdFonts-LICENSE.txt': {
    name: 'Nerd Fonts glyphs',
    license: 'MIT AND Apache-2.0 AND CC-BY-4.0 AND OFL-1.1',
    flags: [
      flag(
        'no-text',
        'The file describes the glyph sources but holds no MIT, Apache 2.0 or CC BY 4.0 text; CC BY 4.0 (Codicons) needs attribution with a link to the licence.',
      ),
    ],
  },
};

/** The fonts beside their licences in the UI package; `only` picks the ones a download carries. */
export const fonts = (root: string, only?: string[]) =>
  readdirSync(join(root, FONTS))
    .filter((file) => file.endsWith('.txt') && (!only || only.includes(file)))
    .sort()
    .map((file) => {
      const known = FONT_NAMES[file];

      if (!known) throw new Error(`${FONTS}/${file} is a font licence notices doesn't know.`);

      return declare(root, {
        name: known.name,
        version: 'font',
        license: known.license,
        texts: [`${FONTS}/${file}`],
        flags: [
          ...(known.flags ?? []),
          ...(known.license === 'OFL-1.1'
            ? [flag('copyleft', 'OFL-1.1: the font stays under the OFL and may not be sold alone')]
            : []),
        ],
      });
    });

const frontMatter = (source: string, key: string) =>
  new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(source.split(/^---$/m)[1] ?? '')?.[1]?.trim();

/** The skills the app installs that come from other projects: those whose SKILL.md names a licence. */
const skills = (root: string) =>
  release.skills.flatMap((name) => {
    const folder = `apps/app/desktop/skills/${name}`;
    const source = readFileSync(join(root, folder, 'SKILL.md'), 'utf8');
    const license = frontMatter(source, 'license');

    if (!license) return [];

    const origin = frontMatter(source, 'source') ?? frontMatter(source, 'github-repo') ?? '';
    const copyright = copyrightLines([text(root, `${folder}/LICENSE`)]);

    return [
      declare(root, {
        name: `${name} skill`,
        version: 'skill',
        license: license.replace(/\.\s.*$/, ''),
        copyright: copyright.length ? copyright : [`${origin} contributors`],
        texts: [`${folder}/LICENSE`],
        note: `From ${origin}, changed for Visor as its SKILL.md says.`,
      }),
    ];
  });

/** Art and marks of other owners that the app draws. Nothing records them, so they're named here. */
const marks = (root: string) => [
  declare(root, {
    name: 'Working pets',
    version: 'art',
    license: 'UNKNOWN',
    copyright: [],
    note: 'packages/ui/src/pets/assets: animated Clawd (Anthropic), Codex (OpenAI) and Copilot (GitHub) characters. Clawd and Copilot are pixel art drawn for Visor. The Codex pet is OpenAI’s own Codex companion art, from the sprite sheet the Codex app downloads.',
    flags: [
      flag(
        'no-licence',
        'The characters are other companies’ mascots and trademarks, shown as fan art with no licence from their owners and no affiliation with them. The Codex pet is OpenAI’s own artwork and isn’t covered by this repository’s MIT licence. Any of them will be removed at its owner’s request.',
      ),
    ],
  }),
  declare(root, {
    name: 'Brand marks',
    version: 'art',
    license: 'CC0-1.0',
    copyright: ['Simple Icons contributors', 'Immich', 'Beszel'],
    note: 'packages/ui/src/BrandIcons.tsx: Simple Icons paths (CC0-1.0), the Immich flower from immich-app/immich and the Beszel mark (MIT). The marks remain their owners’ trademarks.',
    flags: [
      flag(
        'unusual',
        "The Immich flower comes from immich-app/immich (design/immich-logo.svg), whose repository is AGPL-3.0; its logo's terms aren't stated. Trademarks need no licence text but aren't granted by CC0.",
      ),
    ],
  }),
  declare(root, {
    name: 'Lobe Icons provider marks',
    version: '1.104.0',
    license: 'MIT',
    copyright: ['Copyright (c) 2023 LobeHub'],
    texts: [`${TEXTS}/LobeIcons-MIT.txt`],
    note: 'packages/ui/src/BrandIcons.tsx: the Fireworks, Vercel and opencode marks, from @lobehub/icons-static-svg. The marks remain their owners’ trademarks.',
  }),
];

const ANDROID_GRADLE = 'apps/frame/android/build.gradle.kts';

/**
 * The Android app's libraries: the Gradle file's `implementation` dependencies and, from their
 * published POMs, what they pull in. A changed dependency fails here until this list follows it.
 */
const ANDROID: Record<string, { version: string; transitive?: boolean; notices?: string[] }> = {
  'com.squareup.okhttp3:okhttp': {
    version: '4.12.0',
    notices: [`${TEXTS}/OkHttp-PublicSuffix-NOTICE.txt`],
  },
  'com.squareup.okhttp3:okhttp-sse': { version: '4.12.0' },
  'com.squareup.okio:okio-jvm': { version: '3.6.0', transitive: true },
  'org.jetbrains:annotations': { version: '13.0', transitive: true },
};

export const androidLibraries = (root: string) => {
  const gradle = readFileSync(join(root, ANDROID_GRADLE), 'utf8');
  const kotlin = /id\("org\.jetbrains\.kotlin\.android"\) version "([^"]+)"/.exec(gradle)?.[1];

  const declared = Array.from(
    gradle.matchAll(/^\s*implementation\("([^:"]+:[^:"]+):([^"]+)"\)/gm),
    ([, id, version]) => `${id}@${version}`,
  ).sort();

  const listed = Object.entries(ANDROID)
    .filter(([, item]) => !item.transitive)
    .map(([id, item]) => `${id}@${item.version}`)
    .sort();

  if (!kotlin || !Bun.deepEquals(declared, listed))
    throw new Error(
      `${ANDROID_GRADLE}'s dependencies changed: update ANDROID in tooling/notices/components.ts.`,
    );

  const libraries: typeof ANDROID = {
    ...ANDROID,
    'org.jetbrains.kotlin:kotlin-stdlib': { version: kotlin },
  };

  return Object.entries(libraries).map(([id, item]) => {
    const notices = item.notices ?? [];

    return declare(root, {
      name: id,
      version: item.version,
      license: 'Apache-2.0',
      // The developers each library's POM names.
      copyright: [id.startsWith('com.squareup') ? 'Square, Inc.' : 'JetBrains (Kotlin Team)'],
      texts: [`${TEXTS}/Apache-2.0.txt`],
      notices,
      flags: notices.length
        ? [
            flag(
              'copyleft',
              "OkHttp carries Mozilla's Public Suffix List (publicsuffixes.gz) under MPL-2.0; it ships unmodified with its notice.",
            ),
          ]
        : [],
    });
  });
};

// Where the iPhone app pins what it links: Ghostty's commit, whisper.cpp's release and Sentry's version.
const IOS_PINS = {
  ghostty: { file: 'tooling/ios-ghostty.ts', version: /const COMMIT = '([0-9a-f]{12})/ },
  whisper: {
    file: 'apps/ios/WhisperCore/Package.swift',
    version: /releases\/download\/v([\d.]+)\//,
  },
  sentry: {
    file: 'apps/ios/Visor.xcodeproj/project.pbxproj',
    version: /sentry-cocoa";\s*requirement = \{\s*kind = exactVersion;\s*version = ([\d.]+);/,
  },
};

const iosPin = (root: string, name: keyof typeof IOS_PINS) => {
  const { file, version } = IOS_PINS[name];
  const found = version.exec(readFileSync(join(root, file), 'utf8'))?.[1];

  if (!found) throw new Error(`${file} no longer pins ${name}'s version.`);

  return found;
};

/** What the iPhone app links beyond its own Swift, each at the version its build pins. */
export const iosLibraries = (root: string) => [
  declare(root, {
    name: 'libghostty-vt (Ghostty)',
    version: iosPin(root, 'ghostty'),
    license: 'MIT',
    texts: [`${TEXTS}/Ghostty-MIT.txt`],
    note: 'The terminal, built from Ghostty at that commit by `bun run ios:ghostty` and linked into the app.',
  }),
  declare(root, {
    name: 'whisper.cpp and ggml',
    version: iosPin(root, 'whisper'),
    license: 'MIT',
    texts: [`${TEXTS}/whisper.cpp-MIT.txt`],
    note: 'On-device dictation, from the release xcframework.',
    flags: [
      flag(
        'no-text',
        "whisper.cpp's release xcframework ships no licence text; the MIT text kept here carries the copyright line of whisper.cpp's repository.",
      ),
    ],
  }),
  declare(root, {
    name: 'Sentry Cocoa',
    version: iosPin(root, 'sentry'),
    license: 'MIT',
    texts: [`${TEXTS}/SentryCocoa-MIT.txt`],
    note: 'Error reports, sent only once the owner turns them on.',
  }),
];

const KIOSK = 'apps/frame/android/src/main/kotlin/com/visor/frame/MainActivity.kt';

/** The Home HQ kiosk code the Android app adapts, whose MIT licence its source quotes. */
export const adaptedKiosk = (): Entry => {
  const source = readFileSync(join(import.meta.dir, '../..', KIOSK), 'utf8');
  const quoted = /^ \* (MIT License\n[\s\S]*?)\n \*\//m.exec(source)?.[1];

  if (!quoted) throw new Error(`${KIOSK} no longer quotes the Home HQ kiosk's licence.`);

  const text = quoted.replace(/^ \*(?: |$)/gm, '');

  return {
    name: 'Home HQ kiosk (wesbos/photo-frame-dashboard)',
    version: 'adapted code',
    license: 'MIT',
    chosen: 'MIT',
    copyright: copyrightLines([{ file: 'LICENSE', text }]),
    texts: [{ file: 'LICENSE', text }],
    notices: [],
    flags: [],
    note: 'The owner menu gesture, immersive mode and retry are adapted from its kiosk.',
  };
};

const VOICE_LICENSES: Record<keyof typeof VOICES, { license: string; why: string }> = {
  glados: {
    license: 'MIT',
    why: "dnhkng/GlaDOS is MIT, but the voice is trained on Valve's Portal recordings of GLaDOS, which no licence covers.",
  },
  hal: {
    license: 'Apache-2.0',
    why: 'The model card says Apache-2.0, but the voice is trained on audio from 2001: A Space Odyssey, which no licence covers.',
  },
};

/** The voices the app downloads the first time one speaks. */
export const fetchedOnUse = (): Fetched[] =>
  Object.values(VOICES).map((voice) => ({
    name: `${voice.name} voice (Piper)`,
    source: voice.source.model.url,
    license: VOICE_LICENSES[voice.id].license,
    flags: [flag('unusual', VOICE_LICENSES[voice.id].why)],
  }));

/** What the desktop app carries beyond npm packages and the CLI. */
export const desktopComponents = (root: string) => [
  bunRuntime(root),
  ...desktopRuntime(root),
  agentDesktop(root),
  ...fonts(root),
  ...skills(root),
  ...marks(root),
];
