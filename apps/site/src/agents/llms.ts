import { docsUrl, SITE_ORIGIN } from '@visor/shared/site';

import { FROM_CHECKOUT, GITHUB, INSTALL_STEPS } from '../links';

/** The README's sections an agent needs to install, run and understand Visor, in this order. */
const SECTIONS = ['Install', 'Run from a checkout', 'How it works', 'Docs'];

/**
 * A README section's body, from its `## ` heading to the next one. A missing section fails the build,
 * so a renamed heading can't publish agent files without it.
 */
export const section = (readme: string, title: string) => {
  const text = readme.replaceAll('\r\n', '\n');
  const body = new RegExp(`^## ${title}\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm')
    .exec(text)?.[1]
    ?.trim();

  if (!body)
    throw new Error(
      `The README has no "## ${title}" section, which /llms.txt and /llms-full.txt need.`,
    );

  return body;
};

/** The README's relative links, made absolute so they work outside the repository. */
export const absoluteLinks = (markdown: string) =>
  markdown.replace(/\]\((?!https?:|#|mailto:)([^)]+)\)/g, (_, target: string) => {
    if (target.startsWith('../../')) return `](${GITHUB}/${target.slice('../../'.length)})`;

    return `](${GITHUB}/blob/main/${target.replace(/^\.\//, '')})`;
  });

const SUMMARY =
  '> Visor is a local development agent. It walks tasks through Research, Branch, Reproduce, Implement, Validate, Review, Publish and Babysit to green pull requests, with one agent conversation per task. The desktop app is for macOS on Apple silicon and Linux on x86-64.';

/**
 * /llms.txt (llmstxt.org): the canonical reading list for agents, a summary and links, with the docs
 * list taken from the README so it never drifts. /llms-full.txt has the content itself.
 */
export const llmsIndex = (readme: string) =>
  [
    '# Visor',
    '',
    SUMMARY,
    '',
    'This is the canonical reading list for agents. For the install steps, how it works and the docs in one file, fetch llms-full.txt.',
    '',
    '## Site',
    `- [Home](${SITE_ORIGIN}/): Visor itself, the software factory, Needs you, linked machines, features, themes, the tour and the download. One request can split into runs on several machines and models, Combine stacks their work, and a council of models can review it.`,
    `- [Docs](${docsUrl('')}): Install, connect models, GitHub and Jira, use Visor, and troubleshoot it.`,
    `- [llms-full.txt](${SITE_ORIGIN}/llms-full.txt): Install, run from a checkout, how it works and the docs, in one file.`,
    '',
    '## Install',
    `- [Latest release](${GITHUB}/releases/latest): The DMG for macOS on Apple silicon, and .deb, .rpm and Arch packages for Linux on x86-64.`,
    `- [Install steps](${INSTALL_STEPS}): macOS, Linux and first launch, in the docs.`,
    `- [Run from a checkout](${FROM_CHECKOUT}): Bun canary, then install, build the CLI and start the dev server.`,
    '',
    '## Docs',
    absoluteLinks(section(readme, 'Docs')),
    '',
    '## Source',
    `- [GitHub](${GITHUB}): MIT licensed.`,
    '',
  ].join('\n');

/** /llms-full.txt: the summary, then the README's install, run, how-it-works and docs sections. */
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
