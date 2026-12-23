import { join } from 'node:path';

import { ORANGE_DISC } from '../stand-ins/picture';
import type { EvalCase } from './case';

type Files = Readonly<Record<string, string>>;

const commitProject = async (root: string, files: Files) => {
  for (const [path, content] of Object.entries(files)) {
    await Bun.write(join(root, path), path.endsWith('.png') ? ORANGE_DISC : content);
  }

  await Bun.$`git init -q && git add -A && git commit -qm start`.cwd(root).quiet();
};

const PACKAGE = { 'package.json': '{ "name": "shop", "version": "1.0.0" }\n' };

const council = (model: string) => `---
description: Two reviewers check code for bugs.
bestOfN:
  workers:
    - model: ${model}
      count: 2
  reviewers:
    - model: ${model}
---

Review this code for bugs: $@
`;

export const writeProject = async (
  { files, otherProject, profile: profileFiles }: EvalCase,
  { root, profile, model }: { root: string; profile: string; model: string },
) => {
  await commitProject(root, { ...PACKAGE, ...files });

  if (otherProject) await commitProject(`${root}-other`, otherProject);

  const kept = { 'councils/code-check.md': council(model), ...profileFiles };

  for (const [path, content] of Object.entries(kept)) {
    await Bun.write(join(profile, path), content);
  }
};
