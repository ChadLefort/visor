import { join } from 'node:path';

import { docsUrl, GITHUB, SITE_ORIGIN } from '@visor/shared/site';
import type { APIRoute } from 'astro';

import { FROM_CHECKOUT, INSTALL_STEPS, TERMINAL_STEPS, WINDOWS_STEPS } from '../links';

const SECTIONS = ['Install', 'Run from a checkout', 'How it works', 'Docs'];

const section = (readme: string, title: string) => {
  const text = readme.replaceAll('\r\n', '\n');

  const body = new RegExp(`^## ${title}\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm')
    .exec(text)?.[1]
    ?.trim();

  if (!body) {
    throw new Error(
      `The README has no "## ${title}" section, which /llms.txt and /llms-full.txt need.`,
    );
  }

  return body;
};

const absoluteLinks = (markdown: string) =>
  markdown.replaceAll(/\]\((?!https?:|#|mailto:)([^)]+)\)/g, (_, target: string) => {
    if (target.startsWith('../../')) return `](${GITHUB}/${target.slice('../../'.length)})`;

    return `](${GITHUB}/blob/main/${target.replace(/^\.\//, '')})`;
  });

const SUMMARY =
  '> Visor is an app for working with coding agents side by side. It walks tasks through Research, Branch, Reproduce, Implement, Validate, Review, Publish and Babysit to green pull requests, with one agent conversation per task. The desktop app is for macOS 27 or newer on Apple silicon, Linux on x86-64, and Windows on x64, where Visor needs WSL and runs inside it. A download for the terminal, without the desktop app, also runs on arm64 Linux.';

export const llmsIndex = (readme: string) =>
  [
    '# Visor',
    '',
    SUMMARY,
    '',
    'This is the canonical reading list for agents. For the install steps, how it works and the docs in one file, fetch llms-full.txt.',
    '',
    '## Site',
    `- [Home](${SITE_ORIGIN}/): Visor itself, workflows, linked tickets and pull requests, VMs, Needs you, the iPhone app, themes, the tour and the download. One request can split into runs on several machines and models, Combine stacks their work, and a council of models can review it.`,
    `- [Docs](${docsUrl('')}): Install, connect models, GitHub and Jira, use Visor, and troubleshoot it.`,
    `- [llms-full.txt](${SITE_ORIGIN}/llms-full.txt): Install, run from a checkout, how it works and the docs, in one file.`,
    '',
    '## Install',
    `- [Latest release](${GITHUB}/releases/latest): The DMG for macOS 27 or newer on Apple silicon, a .zip for Windows on x64, .deb, .rpm and Arch packages for Linux on x86-64, and .tar.gz files with Visor for the terminal.`,
    `- [Install steps](${INSTALL_STEPS}): macOS, Linux and first launch, in the docs.`,
    `- [Install on Windows (WSL)](${WINDOWS_STEPS}): Visor runs in WSL, and the Windows app installs WSL if it's missing. 0.2.0 is the first version with it.`,
    `- [Install for the terminal](${TERMINAL_STEPS}): Visor without the desktop app, also for a server without a screen.`,
    `- [Run from a checkout](${FROM_CHECKOUT}): Bun 1.5.0 or later, then install, build the CLI and start the dev server.`,
    '',
    '## Docs',
    absoluteLinks(section(readme, 'Docs')),
    '',
    '## Source',
    `- [GitHub](${GITHUB}): MIT licensed.`,
    '',
  ].join('\n');

export const llmsFull = (readme: string) => {
  const body = SECTIONS.map((title) => `## ${title}\n\n${absoluteLinks(section(readme, title))}`);

  return [
    '# Visor',
    '',
    SUMMARY,
    '',
    `- Site: ${SITE_ORIGIN}`,
    `- Source: ${GITHUB}`,
    `- Latest release: ${GITHUB}/releases/latest`,
    '',
    ...body.flatMap((text) => [text, '']),
  ].join('\n');
};

// oxlint-disable-next-line visor/comments -- Astro runs with apps/site as the working directory
// Astro builds the routes from apps/site, so the root README is two directories up.
export const llmsRoute =
  (render: (readme: string) => string): APIRoute =>
  async () =>
    new Response(render(await Bun.file(join(process.cwd(), '../../README.md')).text()), {
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
