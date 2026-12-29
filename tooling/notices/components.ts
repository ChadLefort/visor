import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { AGENT_DESKTOP } from '@visor/app/desktop/agent-desktop-pin';
import release from '@visor/app/desktop/release.json';
import hutch from '@visor/app/hutch.config';
import { VOICES } from '@visor/app/src/server/speech/voices';
import * as z from 'zod/mini';

import { CEF } from '../ios/cef-pin';
import { GHOSTTY_COMMIT } from '../ios/ghostty-pin';
import { copyrightLines } from './licenses';
import type { Flag, Licensed, Text } from './licenses';

export type Entry = Licensed & { note?: string; platforms?: string[]; whole?: boolean };

export type Fetched = { name: string; source: string; license: string; flags: Flag[] };

// oxlint-disable-next-line visor/comments -- where each upstream text comes from
// Texts kept in tooling/notices/texts, each from its upstream at the pinned version:
// Bun-LICENSE.md   https://github.com/oven-sh/bun/blob/bun-v1.5.0/LICENSE.md
// CEF-LICENSE.txt  https://github.com/chromiumembedded/cef/blob/master/LICENSE.txt
// Apache-2.0.txt   https://www.apache.org/licenses/LICENSE-2.0.txt
// OkHttp-PublicSuffix-NOTICE.txt   okhttp3/internal/publicsuffix/NOTICE in okhttp-4.12.0.jar
// Pi-MIT.txt       https://github.com/earendil-works/pi (its packages ship without it)
// LobeIcons-MIT.txt   https://github.com/lobehub/lobe-icons/blob/master/LICENSE
// Ghostty-MIT.txt  LICENSE-GHOSTTY in @opentui/core, which links the same libghostty-vt
// whisper.cpp-MIT.txt   the MIT licence with whisper.cpp's copyright line, as its release xcframework ships no text
// qrcodegen-MIT.txt   the header of QrCode.java in qrcodegen-1.8.0-sources.jar on Maven Central
// SentryCocoa-MIT.txt   LICENSE.md in the sentry-cocoa package at its pinned version
const TEXTS = 'tooling/notices/texts';

/** Electrobun's release and the CEF it bundles, which its npm bootstrap doesn't record. */
const ELECTROBUN = { version: '2.0.8', cef: '156.0.7' };

// oxlint-disable-next-line visor/comments -- read in native-devkit.json and WebView2Loader.dll of Electrobun's Windows release
/**
 * What Electrobun's Windows release carries. Its version is the one apps/app/hutch.config.ts pins.
 * WebView2-LICENSE.txt is LICENSE.txt in the NuGet package Microsoft.Web.WebView2 at this version.
 */
const ELECTROBUN_WINDOWS = { version: '2.0.6', bun: '1.4.4', webView2: '1.0.4314.35' };

const FONTS = 'packages/ui/src/assets/fonts';

const text = (root: string, path: string): Text => ({
  file: path.split('/').at(-1) ?? path,
  text: readFileSync(join(root, path), 'utf8').replaceAll(/\r\n?/g, '\n').trim(),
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

const json = (root: string, path: string): unknown =>
  JSON.parse(readFileSync(join(root, path), 'utf8'));

const bun = (root: string, version: string, which: string) =>
  declare(root, {
    name: 'Bun',
    version,
    license: 'MIT AND LGPL-2.0-only AND LGPL-2.1-only',
    // Bun's licence names no copyright holder.
    copyright: ['oven-sh/bun contributors'],
    texts: [`${TEXTS}/Bun-LICENSE.md`],
    note: `${which} It statically links JavaScriptCore and WebKit (LGPL-2) and tinycc (LGPL-2.1), and the libraries its licence lists.`,
    flags: [
      flag(
        'copyleft',
        'Bun statically links JavaScriptCore (LGPL-2) and tinycc (LGPL-2.1). Bun publishes its WebKit fork and how to relink at https://github.com/oven-sh/webkit, which a binary download must point at.',
      ),
    ],
  });

export const bunRuntime = (root: string) => {
  const { engines } = z
    .object({ engines: z.object({ bun: z.string() }) })
    .parse(json(root, 'package.json'));

  const version = /\d+\.\d+\.\d+/.exec(engines.bun)?.[0] ?? engines.bun;

  return bun(root, version, `The Bun that builds the release, ${version} or later.`);
};

const chromium = (root: string) =>
  declare(root, {
    name: 'Chromium Embedded Framework',
    version: ELECTROBUN.cef,
    license: 'BSD-3-Clause',
    texts: [`${TEXTS}/CEF-LICENSE.txt`],
    note: 'The browser pane, from the release Electrobun bundles. Chromium and its own third-party code come with it; their notices are the CEF distribution’s CREDITS.html, which isn’t in the app.',
    flags: [
      flag(
        'no-text',
        "Chromium's credits (hundreds of licences, some LGPL and MPL) aren't in the app; CEF builds them into chrome://credits, but the app doesn't carry them as a file.",
      ),
    ],
  });

const electrobun = (root: string, version: string) =>
  declare(root, {
    name: 'Electrobun',
    version,
    license: 'MIT',
    texts: ['node_modules/electrobun/LICENSE'],
    note: 'The launcher, libNativeWrapper, libElectrobunCore, libasar, process helpers, bspatch, zig-zstd, main.js and the preload scripts.',
    flags: [
      flag(
        'no-text',
        "Electrobun's bspatch and zig-zstd helpers carry bsdiff (BSD-2-Clause) and Zstandard (BSD-3-Clause OR GPL-2.0); Electrobun's release ships no notices for them.",
      ),
    ],
  });

const desktopRuntime = (root: string) => {
  const installed = String(
    z.object({ version: z.unknown() }).parse(json(root, 'node_modules/electrobun/package.json'))
      .version,
  );

  if (installed !== ELECTROBUN.version) {
    throw new Error(
      `Electrobun is ${installed}: check the CEF it bundles and update ELECTROBUN in tooling/notices/components.ts.`,
    );
  }

  return [electrobun(root, ELECTROBUN.version), chromium(root)];
};

const agentDesktop = (root: string) =>
  declare(root, {
    name: 'agent-desktop',
    version: AGENT_DESKTOP.version,
    license: 'Apache-2.0',
    // The release and its Apache text name no copyright holder; the project is Vercel Labs'.
    copyright: ['vercel-labs/agent-desktop contributors'],
    texts: [`${TEXTS}/Apache-2.0.txt`],
    platforms: ['darwin-arm64'],
    note: 'The binary from https://github.com/vercel-labs/agent-desktop releases, in the app’s bin directory.',
    flags: [
      flag(
        'no-text',
        "agent-desktop's release archive carries only its binaries: the Rust crates compiled into it aren't listed.",
      ),
    ],
  });

const FONT_NAMES: Record<string, { name: string; license: string }> = {
  'JetBrainsMono-OFL.txt': { name: 'JetBrains Mono', license: 'OFL-1.1' },
  'Roboto-OFL.txt': { name: 'Roboto', license: 'OFL-1.1' },
  'NerdFonts-LICENSE.txt': {
    name: 'Nerd Fonts glyphs',
    license: 'MIT AND Apache-2.0 AND CC-BY-4.0 AND OFL-1.1',
  },
};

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
        flags:
          known.license === 'OFL-1.1'
            ? [flag('copyleft', 'OFL-1.1: the font stays under the OFL and may not be sold alone')]
            : [],
      });
    });

const SkillFrontMatterSchema = z.object({
  license: z.optional(z.string()),
  metadata: z.optional(
    z.object({ source: z.optional(z.string()), 'github-repo': z.optional(z.string()) }),
  ),
});

const frontMatter = (source: string) =>
  SkillFrontMatterSchema.parse(Bun.YAML.parse(source.split(/^---$/m)[1] ?? ''));

export const skills = (root: string) =>
  release.skills.flatMap((name) => {
    const directory = `apps/app/desktop/skills/${name}`;
    const source = readFileSync(join(root, directory, 'SKILL.md'), 'utf8');
    const { license, metadata } = frontMatter(source);

    if (!license) return [];

    const origin = metadata?.source ?? metadata?.['github-repo'];

    if (!origin) throw new Error(`${directory}/SKILL.md has a licence but no metadata source.`);

    const copyright = copyrightLines([text(root, `${directory}/LICENSE`)]);

    return [
      declare(root, {
        name: `${name} skill`,
        version: 'skill',
        license: license.replace(/\.\s.*$/, ''),
        copyright: copyright.length ? copyright : [`${origin} contributors`],
        texts: [`${directory}/LICENSE`],
        note: `From ${origin}, changed for Visor as its SKILL.md says.`,
      }),
    ];
  });

const pets = (root: string) =>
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
  });

export const logos = (root: string) => [
  declare(root, {
    name: 'Brand marks',
    version: 'art',
    license: 'CC0-1.0',
    copyright: ['Simple Icons contributors', 'Immich', 'Beszel'],
    note: 'packages/ui/src/marks/BrandIcons.tsx: Simple Icons paths (CC0-1.0), the Immich flower from immich-app/immich and the Beszel mark (MIT). The marks remain their owners’ trademarks.',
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
    note: 'packages/ui/src/marks/BrandIcons.tsx: the Fireworks, Vercel, opencode and xAI marks, from @lobehub/icons-static-svg. The marks remain their owners’ trademarks.',
  }),
];

export const marks = (root: string) => [pets(root), ...logos(root)];

const ANDROID_GRADLE = 'apps/frame/android/build.gradle.kts';

/**
 * The Android app's libraries: the Gradle file's `implementation` dependencies and, from their
 * published POMs, what they pull in. A changed dependency fails here until this list follows it.
 */
const ANDROID: Record<
  string,
  {
    version: string;
    transitive?: boolean;
    notices?: string[];
    mit?: { copyright: string; text: string };
  }
> = {
  'com.squareup.okhttp3:okhttp': {
    version: '4.12.1',
    notices: [`${TEXTS}/OkHttp-PublicSuffix-NOTICE.txt`],
  },
  'com.squareup.okhttp3:okhttp-sse': { version: '4.12.1' },
  'io.nayuki:qrcodegen': {
    version: '1.8.0',
    mit: { copyright: 'Project Nayuki', text: `${TEXTS}/qrcodegen-MIT.txt` },
  },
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

  if (!kotlin || !Bun.deepEquals(declared, listed)) {
    throw new Error(
      `${ANDROID_GRADLE}'s dependencies changed: update ANDROID in tooling/notices/components.ts.`,
    );
  }

  const libraries: typeof ANDROID = {
    ...ANDROID,
    'org.jetbrains.kotlin:kotlin-stdlib': { version: kotlin },
  };

  return Object.entries(libraries).map(([id, item]) => {
    const notices = item.notices ?? [];

    return declare(root, {
      name: id,
      version: item.version,
      license: item.mit ? 'MIT' : 'Apache-2.0',
      copyright: [
        item.mit?.copyright ??
          (id.startsWith('com.squareup') ? 'Square, Inc.' : 'JetBrains (Kotlin Team)'),
      ],
      texts: [item.mit?.text ?? `${TEXTS}/Apache-2.0.txt`],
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

const IOS_PINS = {
  whisper: {
    files: ['packages/apple/WhisperCore/Package.swift'],
    version: /releases\/download\/v([\d.]+)\//,
  },
  sentry: {
    files: [
      'apps/ios/Visor.xcodeproj/project.pbxproj',
      'apps/macos/VisorMac.xcodeproj/project.pbxproj',
    ],
    version: /sentry-cocoa";\s*requirement = \{\s*kind = exactVersion;\s*version = ([\d.]+);/,
  },
};

const iosPin = (root: string, name: keyof typeof IOS_PINS) => {
  const { files, version } = IOS_PINS[name];

  const pinned = new Set(
    files.map((file) => version.exec(readFileSync(join(root, file), 'utf8'))?.[1]),
  );

  const [found] = pinned;

  if (!found || pinned.size > 1) {
    throw new Error(`${files.join(' and ')} should pin one version of ${name}.`);
  }

  return found;
};

export const iosLibraries = (root: string) => [
  declare(root, {
    name: 'Chromium Embedded Framework',
    version: CEF.version,
    license: 'BSD-3-Clause',
    texts: [`${TEXTS}/CEF-LICENSE.txt`],
    platforms: ['Mac'],
    note: 'The browser pane. The notices of Chromium and its own third-party code are in the app as `Contents/Resources/Chromium-CREDITS.html`.',
  }),
  declare(root, {
    name: 'libghostty-vt (Ghostty)',
    version: GHOSTTY_COMMIT.slice(0, 12),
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

export const adaptedKiosk = (): Entry => {
  const source = readFileSync(join(import.meta.dir, '../..', KIOSK), 'utf8');
  const quoted = /^ \* (MIT License\n[\s\S]*?)\n \*\//m.exec(source)?.[1];

  if (!quoted) throw new Error(`${KIOSK} no longer quotes the Home HQ kiosk's licence.`);

  const text = quoted.replaceAll(/^ \*(?: |$)/gm, '');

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

export const fetchedOnUse = (): Fetched[] =>
  Object.values(VOICES).map((voice) => ({
    name: `${voice.name} voice (Piper)`,
    source: voice.source.model.url,
    license: VOICE_LICENSES[voice.id].license,
    flags: [flag('unusual', VOICE_LICENSES[voice.id].why)],
  }));

export const INSTALLED_SEPARATELY = [
  {
    name: 'devvm',
    source: 'https://github.com/devvmhq/devvm',
    license: 'MIT',
    copyright: 'Copyright (c) 2026 w3cj',
    use: 'Makes and runs the Linux VMs that Visor works in.',
  },
];

export const desktopComponents = (root: string) => [
  bunRuntime(root),
  ...desktopRuntime(root),
  agentDesktop(root),
  ...fonts(root),
  ...skills(root),
  ...marks(root),
];

export const windowsComponents = (root: string) => {
  if (hutch.electrobun.version !== ELECTROBUN_WINDOWS.version) {
    throw new Error(
      `The app builds with Electrobun ${hutch.electrobun.version}: update ELECTROBUN_WINDOWS in tooling/notices/components.ts.`,
    );
  }

  return [
    bun(root, ELECTROBUN_WINDOWS.bun, "The Bun of Electrobun's Windows release."),
    electrobun(root, ELECTROBUN_WINDOWS.version),
    declare(root, {
      name: 'Chromium Embedded Framework wrapper',
      version: ELECTROBUN.cef,
      license: 'BSD-3-Clause',
      texts: [`${TEXTS}/CEF-LICENSE.txt`],
      note: 'The C++ code that libNativeWrapper.dll is compiled with. Chromium itself isn’t in the app.',
    }),
    declare(root, {
      name: 'Microsoft Edge WebView2 loader',
      version: ELECTROBUN_WINDOWS.webView2,
      license: 'BSD-3-Clause',
      texts: [`${TEXTS}/WebView2-LICENSE.txt`],
      note: 'WebView2Loader.dll, which finds the WebView2 that Windows has.',
    }),
  ];
};
