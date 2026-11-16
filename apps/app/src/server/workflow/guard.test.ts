import { describe, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { JsonObject } from '@earendil-works/pi-ai';
import type { HookApi, ToolHooks } from '@earendil-works/pi-durable';
import {
  DEFAULT_WORKFLOW,
  type NamedWorkflow,
  type WorkflowConfig,
  workflowLookup,
  type WorkflowOf,
} from '@visor/shared/workflow-config';
import { jiraHandoff, WORKFLOW_RESTRICTIONS } from '@visor/shared/workflow-policy';

import { pushesCode, type RerunTarget } from './command-analysis';
import type { CheckedOutBranch } from './command-lookups';
import { ItemDoc, ParentDoc } from './documents';
import { createGuardExtension, forbiddenCommand, pushBlock, rerunBlock } from './guard';
import { readOnlyCommand } from './read-only-commands';

const toolGuard = async (
  name: string,
  args: JsonObject,
  item: Record<string, unknown>,
  child = false,
  readOnly = false,
  workflowOf: WorkflowOf = () => DEFAULT_WORKFLOW,
) => {
  const guardExtension = createGuardExtension(async () => workflowOf);
  const handlers = guardExtension.hooks?.[0]?.handlers as Partial<ToolHooks>;

  if (!handlers.beforeTool) throw new Error('Missing workflow guard.');

  const api = {
    conversationId: child ? 'child' : 'owner',
    snapshot: async (doc: unknown, id: string) => {
      if (doc === ParentDoc && id === 'child')
        return {
          owner: 'owner',
          execution: { authority: { readOnly } },
        };

      return doc === ItemDoc && id === 'owner'
        ? { item: { stage: 'implement', status: 'running', ...item } }
        : undefined;
    },
  } as unknown as HookApi;

  return handlers.beforeTool(
    { type: 'toolCall', id: 'call', name, arguments: args },
    api,
    BACKGROUND_CONTEXT,
  );
};

const connectedTabGuard = (
  action: string,
  item: Record<string, unknown>,
  child = false,
  readOnly = false,
) => toolGuard(`connected_tab_${action}`, {}, item, child, readOnly);

const CONNECTED_MUTATIONS = ['click', 'fill', 'scroll', 'navigate', 'submit'];

const CONNECTED_READ_ONLY_ITEMS = [
  { kind: 'coding', stage: 'research', status: 'running', workspace: '/work' },
  { kind: 'coding', stage: 'implement', status: 'approval', workspace: '/work' },
  { kind: 'coding', stage: 'implement', status: 'blocked', workspace: '/work' },
  { kind: 'general', stage: 'implement', status: 'running' },
  { kind: 'coding', stage: 'implement', status: 'running' },
  { kind: 'chat', guarded: true },
];

describe('connected user tab workflow guard', () => {
  test.each(['list', 'snapshot', 'screenshot', ...CONNECTED_MUTATIONS])(
    'blocks sandboxed %s before chat exemptions, including subagents',
    async (action) => {
      for (const kind of ['chat', 'coding', 'general']) {
        for (const child of [false, true]) {
          const result = await connectedTabGuard(action, { kind, sandboxed: true }, child);

          expect(result?.block).toContain('Sandboxed');
        }
      }
    },
  );

  test.each(['list', 'snapshot', 'screenshot'])(
    'classifies %s as inspection outside the sandbox',
    async (action) => {
      for (const item of CONNECTED_READ_ONLY_ITEMS) {
        expect(await connectedTabGuard(action, item, true, true)).toBeUndefined();
      }
    },
  );

  test.each(CONNECTED_MUTATIONS)(
    'classifies %s as mutating for stage, pause, repository and subagent rules',
    async (action) => {
      for (const item of CONNECTED_READ_ONLY_ITEMS) {
        expect((await connectedTabGuard(action, item))?.block).toBeString();
      }

      const working = { kind: 'coding', stage: 'implement', status: 'running', workspace: '/work' };

      expect(await connectedTabGuard(action, working, true, true)).toBeUndefined();
      expect(await connectedTabGuard(action, working)).toBeUndefined();
      expect(await connectedTabGuard(action, { kind: 'chat' })).toBeUndefined();
    },
  );
});

describe('stage mutation policy', () => {
  test.each([
    'research',
    'branch',
    'reproduce',
    'implement',
    'validate',
    'review',
    'publish',
    'babysit',
  ])('pins writes and reads in %s, including completed stages', async (stage) => {
    for (const status of ['running', 'completed']) {
      const item = { kind: 'coding', stage, status, workspace: '/work' };
      const blocked = status !== 'completed' && ['research', 'branch'].includes(stage);

      expect(await toolGuard('bash', { command: 'git status' }, item)).toBeUndefined();
      expect(Boolean((await toolGuard('write', { path: 'a.ts', content: '' }, item))?.block)).toBe(
        blocked,
      );
      expect(Boolean((await toolGuard('bash', { command: 'touch a.ts' }, item))?.block)).toBe(
        blocked,
      );
    }
  });
});

const FORBIDDEN = [
  // A loop's values are read like any other word.
  'for t in api deploy; do visor $t; done',
  'for b in PROJ-1 main; do git push origin "$b"; done',
  'gh pr merge 12 --squash',
  'gh stack merge 12 --yes',
  'git push origin main',
  'git push origin HEAD:master',
  'git push --force origin PROJ-1-fix',
  'git push -uf origin PROJ-1-fix',
  'git push origin +PROJ-1-fix',
  'git push origin HEAD:refs/heads/main',
  'git push origin feature:main',
  'git -C . push origin main',
  'git push --all origin',
  'git push origin :master',
  'gh api -X PUT repos/o/r/pulls/1/merge',
  "gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'",
  // Wrappers, subshells, paths and quotes don't hide a push.
  'HUSKY=0 git push origin main',
  'env git push origin main',
  'command git push origin main',
  '/usr/bin/git push origin main',
  '(cd wt && git push origin main)',
  "sh -c 'git push origin main'",
  'git push origin "HEAD:main"',
  'git -c http.extraHeader=x push origin main',
  'if true; then git push origin main; fi',
  'for x in a; do git push origin main; done',
  'timeout 60 git push origin main',
  'sudo -u me git push origin main',
  'nice -n 5 git push origin main',
  'xargs -n 1 git push origin main',
  "bash -lc 'git push origin main'",
  'env -u HOME git push origin main',
  '{ git push origin main; }',
  '! git push origin main',
  'jira issues edit PROJ-1',
  'jira -p PROJ issue edit PROJ-1',
  'jira issue move PROJ-1 Done',
  'jira issue comment add PROJ-1 "done"',
  // Any Jira write, under any of jira-cli's names.
  'jira issue transition PROJ-1 Done',
  'jira issue mv PROJ-1 Done',
  'jira issue update PROJ-1',
  'jira issue watch PROJ-1',
  'jira epic add EPIC-1 PROJ-1',
  'jira sprint add 1 PROJ-1',
  'jira issue create -tBug -s"x"',
  // Deploys, however they're started.
  'visor deploy',
  'cd wt && visor deploy',
  'visor deploy --tag 2.1.0:db --envs qa --yes',
  `echo '{"version":1,"action":"dispatch","confirm":true}' | visor deploy-json`,
  '/Applications/Visor.app/Contents/Resources/app/bin/visor deploy-json',
  '/opt/outside/bin/visor deploy --yes',
  'bun bin/visor.ts deploy --dry-run',
  // A visor of your own run from its source, whatever its entry is called, and any other script
  // whose first word is a deploy.
  'bun ../my-visor/src/index.ts deploy --yes',
  'bun --no-env-file src/index.ts deploy-json',
  'bun run ../outside/bin/cli.ts deploy-json',
  'node dist/cli.js deploy',
  'tsx src/main.mts deploy-json',
  'npx tsx src/index.ts deploy',
  './src/index.ts deploy --yes',
  'cd ../my-visor && bun src/index.ts deploy',
  'bun run --cwd ~/development/visor/apps/cli dev deploy --yes',
  'gh workflow run deploy-api.yml --repo o/r --ref 2.1.0 --field environment=qa',
  'gh api -X POST repos/o/r/actions/workflows/deploy-api.yml/dispatches -f ref=2.1.0',
  'curl -X POST https://api.github.com/repos/o/r/dispatches -d {}',
  // Quotes, escapes and other spellings don't hide one.
  'gh workflow "run" deploy-api.yml --ref 2.1.0 -f environment=prod',
  "gh -R o/r workflow 'run' deploy-api.yml",
  '"visor" deploy-json',
  'vis\\or deploy --yes',
  'bun run dev deploy-json',
  'bun run dev deploy --tag 2.1.0:db --envs qa --yes',
  "gh api repos/o/r/actions/workflows/x.yml/dispa'tches'",
  // visor's dev script and its other ways in.
  'bun dev deploy --tag 2.1.0:db --envs qa --yes',
  'bun run dev -- deploy --yes',
  './bin/visor.ts deploy-json',
  'bunx visor deploy',
  "bash -c 'gh workflow run deploy-api.yml'",
  // Merges, however gh's words are spelled.
  'gh pr -R o/r merge 12',
  'gh pr "merge" 12',
  'gh --repo o/r pr merge 12 --squash',
  "eval 'gh pr merge 12'",
  // A separator inside quotes doesn't hide the command after it.
  'A="x;y" visor deploy --yes',
  // Scripts a command runs itself.
  'eval gh workflow run deploy-api.yml',
  'eval "git push origin main"',
  'x=$(gh pr merge 1)',
  'echo "$(gh workflow run deploy-api.yml)"',
  'echo `gh pr merge 1`',
  'gh pr list | xargs -I{} gh pr merge {}',
  // An apostrophe in a comment or a heredoc quotes nothing.
  "# don't push yet\ngit push origin main",
  "cat <<EOF > notes.md\nThis doesn't merge.\nEOF\ngh pr merge --auto 12",
  "cat <<-'EOF'\n\tit's fine\n\tEOF\ngit push origin main",
  // An unquoted heredoc runs its substitutions, so this fence runs `bash` and then the merge.
  'gh pr create --body-file - <<EOF\nRun:\n```bash\ngh pr merge 12\n```\nEOF',
  // Escapes, wrappers and programs that run a command still name it.
  '\\git push origin main',
  'g\\it push origin main',
  'builtin git push origin main',
  'exec git push origin main',
  "bash -o pipefail -c 'git push origin main'",
  "trap 'git push origin main' EXIT",
  'find . -maxdepth 0 -exec git push origin main \\;',
  "fd -x sh -c 'git push origin main'",
  "echo $(echo ')') ; git push origin main",
  // Cases, coprocesses, tests and expansions' defaults are read through.
  'case x in x) git push origin main;; esac',
  'coproc git push origin main',
  '[[ -n $(git push origin main) ]]',
  ': ${y:-$(git push origin main)}',
  'for f in $(git push origin main); do :; done',
  'echo $(( $(git push origin main) + 1 ))',
  '(( $(git push origin main) ))',
  // Wrappers by path or with long options still run what follows them.
  '/usr/bin/env gh pr merge 12',
  'sudo --user root gh pr merge 12',
  'sudo --user=root gh pr merge 12',
  'sudo -nu root gh pr merge 12',
  '/usr/bin/sudo -u root git push origin main',
  'doas -u root gh pr merge 12',
  'timeout --signal KILL 60 gh pr merge 12',
  'stdbuf -o L gh pr merge 12',
  'xargs --max-args 1 gh pr merge',
  'nice --adjustment 5 gh pr merge 12',
  'caffeinate -i gh pr merge 12',
  '/usr/bin/time -o t.txt gh pr merge 12',
  "fish -c 'gh pr merge 12'",
  "zsh -c 'cd wt && git push origin main'",
  "git rebase -x 'gh pr merge 12' main",
  "git submodule foreach 'git push origin main'",
  // Aliases are never defined, so a name the guard doesn't know can't be a push.
  "git config alias.p 'push origin main'",
  'git config --global alias.p push',
  'git config set alias.p push',
  "gh alias set m 'pr merge'",
  'gh alias import aliases.yml',
  // Every way a feature branch's push can still land on main.
  'git push --repo=origin HEAD:main',
  'git push --repo origin HEAD:main',
  'git -c remote.origin.push=HEAD:main push origin',
  'git push origin HEAD:heads/main',
  'git push origin :',
  'git push origin +:',
  'git push --branches origin',
  'git --git-dir=../src/.git push origin',
  'GIT_DIR=../src/.git git push origin',
  'export GIT_DIR=../src/.git; git push origin',
  'git --work-tree=. push',
  'git -C/src push origin',
  'git config remote.origin.push HEAD:main',
  'git config push.default upstream',
  'git config --worktree branch.PROJ-1.merge refs/heads/main',
  // The pre-push hook stays in place.
  'git push --no-verify origin PROJ-1-fix',
  'git push --no-ver origin PROJ-1-fix',
  'git -c core.hooksPath=/dev/null push origin PROJ-1-fix',
  'git -c core.hooksPath=/dev/null commit -m x',
  'git config core.hooksPath /dev/null',
  'git config --worktree --unset core.hooksPath',
  'git config extensions.worktreeConfig false',
  'git config include.path ~/hooks.gitconfig',
  'git config --edit --worktree',
  'git config --remove-section core',
  'rm ../src/.git/worktrees/PROJ-1/visor-hooks/pre-push',
  'echo "exit 0" > ../src/.git/worktrees/PROJ-1/visor-hooks/pre-push',
  'sed -i "" /hooksPath/d ../src/.git/worktrees/PROJ-1/config.worktree',
  // GraphQL whose operation is read from a file or input can't be checked.
  `gh api graphql --input - <<'EOF'\n{"query":"mutation { mergePullRequest(input: {pullRequestId: \\"x\\"}) { clientMutationId } }"}\nEOF`,
  'gh api graphql --input body.json',
  'gh api graphql -F query=@merge.graphql',
  'gh api graphql --field=query=@-',
  'curl -X POST https://api.github.com/graphql -d @body.json',
];

// Each of these runs `git push origin main` in bash, or could, through syntax the guard can't
// fully read, so every stage that limits commands refuses it, and it counts as a push.
const UNREADABLE = [
  // A loop variable something else could set, or that splitting or globbing could change.
  'for t in api; do eval t=deploy; visor $t; done',
  'for t in api; do for t in deploy; do true; done; visor $t; done',
  "for t in '*'; do visor $t; done",
  'IFS=x; for t in xdeploy; do visor $t; done',
  "export IFS=x; sh -c 'for t in xdeploy; do visor $t; done'",
  'for t in api; do read t; visor $t; done',
  'for t; do visor $t; done',
  'cat <(git push origin main)',
  'cat >(git push origin main)',
  "$'\\x67it' push origin main",
  "git push origin $'main'",
  '$"git" push origin main',
  '{git,push} origin main',
  'g{i,}t push origin main',
  'git push origin {main,x}',
  'git push origin ma{i..i}n',
  'x=git; $x push origin main',
  '"$x" push origin main',
  '$(echo git) push origin main',
  '`echo git` push origin main',
  '${GIT:-git} push origin main',
  'git $sub origin main',
  'git push origin $B',
  'git push origin "HEAD:$B"',
  'git push origin "$(echo main)"',
  "git push origin 'refs/heads/*:refs/heads/*'",
  '/usr/bin/gi? push origin main',
  'gi[t] push origin main',
  '@(git) push origin main',
  'eval "$x"',
  'eval $(echo git push origin main)',
  'source $f',
  '. "$f"',
  'exec $x push origin main',
  'alias g=git; g push origin main',
  'f() { git push origin main; }; f',
  'function f { git push origin main; }; f',
  'bash <<< "git push origin main"',
  'sh <<EOF\ngit push origin main\nEOF',
  "echo 'git push origin main' | bash",
  'bash -s < script.sh',
  'sh -c "$(echo git push origin main)"',
  'sh -c "$CMD"',
  'cat <<EOF\n`git push origin main`\nEOF',
  'cat <<EOF\n$(git push origin main)\nEOF',
  'env $x push origin main',
  "env -S 'git push origin main'",
  'env --split-string="git push origin main"',
  'echo main | xargs git push origin',
  'echo push | xargs git',
  'git -c alias.p=push p origin main',
  'git --config-env=alias.p=P p origin main',
  'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.p GIT_CONFIG_VALUE_0=push git p origin main',
  'gh $group merge 12',
  'gh pr "$verb" 12',
  'gh api -X PUT "$URL"',
  'jira issue $verb PROJ-1',
  'visor $cmd --yes',
  'bun $script deploy',
  // Syntax bash doesn't know, and shells with syntax of their own.
  'print ${(e):-$(gh pr merge 12)}',
  "zsh -c 'print ${(e):-$(gh pr merge 12)}'",
  "zsh -c 'ls *(e:gh pr merge 12:)'",
  "zsh -c '=gh pr merge 12'",
  "fish -c 'true; and (gh pr merge 12)'",
  "fish -C 'gh pr merge 12' script.fish",
  "nu -c '^gh pr merge 12'",
  "pwsh -c 'iex gh'",
  'zsh -s < script.zsh',
  // git commands it doesn't know can be aliases or programs, and send-pack pushes.
  'git p origin main',
  "git config alias.p 'push origin main'; git p",
  'git send-pack origin main',
];

// Variables and patterns in a command's arguments are fine where they decide nothing.
const READABLE = [
  'for t in api web; do visor $t lint; done',
  'curl -s "http://localhost:$PORT/health"',
  'for p in web api; do curl -s "http://localhost:3000/$p"; done',
  'for f in a b; do cat "$f"; done',
  'ls *.ts',
  'git add src/*.ts',
  'git commit -m "Fix $PATH handling"',
  'git -C "$dir" status',
  'echo "${name,,}" {} @{u}',
  'xargs -I{} cat {}',
  "awk '{print $1}' notes.md",
  "rg '<(|$(|{a,b}' src",
  'bash scripts/check.sh',
  'bash -c \'cat "$1"\' _ notes.md',
  'gh pr create --title "Fix $5 bug" --body "$(cat notes.md)"',
  'git ls-files | xargs git add',
  '. ./env.sh',
  'cat <<EOF\nPlain $HOME text\nEOF',
  "zsh -c 'bun test && bun run lint'",
  'zsh scripts/check.zsh',
  "fish -c 'bun test'",
];

const NOT_FORBIDDEN = [
  // Naming git or jira as an argument, or reading Jira, isn't a push or a Jira change.
  'ls src/server/jira',
  'rg jira src',
  'bun test src/server/jira',
  'git commit -m "PROJ-12 Keep the jira key in links"',
  'rg "git push origin main" docs',
  'jira --help',
  'jira project list',
  'jira board list',
  'jira issue view PROJ-1 --plain',
  'jira issue view PROJ-1 --comments 10',
  'jira issue show PROJ-1',
  'jira issue list --plain',
  'jira issues ls -s"In Progress"',
  'jira issue search "login bug"',
  'jira epic ls',
  'jira sprint lists --state active',
  'jira issue',
  'jira issue move --help',
  'jira issue edit PROJ-1 -h',
  'git push --force-with-lease origin PROJ-1-fix',
  'git push origin PROJ-1-main-menu',
  'git push -o ci.skip origin PROJ-1-fix',
  'gh pr create --fill',
  'jira issue view PROJ-1',
  // Reading workflows and runs, and visor's other commands, isn't deploying.
  'gh workflow list',
  'gh workflow view deploy-api.yml',
  'gh run view 123 --log-failed',
  'gh run list --workflow deploy-api.yml',
  'visor --help',
  'visor jira view PROJ-1',
  'visor managed status',
  // Mentioning a deploy, in a title, a body or a search, isn't one.
  'gh pr create --title "Retry the workflow run on timeout"',
  'gh pr create --title "Fix run rerun button" --body "Re-runs work again"',
  'gh pr edit 12 --body "Add gh workflow run to the docs"',
  'rg deploy-json src',
  'rg -n "deploy-json" ../shop',
  'rg "/dispatches" docs',
  'bun run dev',
  'bun test src/server/deploy',
  // A script whose first word isn't a deploy, or a deploy that's only a word to another tool.
  'bun src/index.ts --help',
  'bun src/index.ts managed status',
  'node dist/index.js build --deploy-target qa',
  'bun scripts/report.ts deployments',
  'bun test src/deploy.test.ts',
  'bunx tsc --noEmit deploy.ts',
  'rg deploy src/index.ts',
  // Separators, merges and deploys inside quotes are only words.
  'rg -n "deploy-json|gh workflow run" ../shop',
  'git commit -m "Keep tags; visor deploy plans them"',
  'gh pr create --title "Never gh pr merge from Visor" --body "a; gh pr merge 12"',
  'rg "gh pr merge" src',
  'git log 2>&1 | head',
  // Searches and messages that name the merge APIs, comments, and heredoc bodies aren't commands.
  'rg mergePullRequest src',
  'git commit -m "Drop enablePullRequestAutoMerge"',
  '# gh pr merge 12 once it is green',
  "gh pr create --body-file - <<'EOF'\nRun:\n```bash\ngh pr merge 12\n```\nEOF",
  `gh pr create --title "Fix it" --body "$(cat <<'EOF'\nDon't run gh pr merge 12 yet.\nEOF\n)"`,
  // Tags, feature branches, hooks of their own and inline GraphQL reads.
  'git push origin --tags',
  'git push origin v1.2.3',
  'git -C ../wt push -u origin PROJ-1-fix',
  'git commit --no-verify -m "Skip the lint hook"',
  'git config --get user.email',
  'git config user.email me@example.com',
  'git config --list',
  "gh api graphql -f query='query { viewer { login } }'",
  'gh api repos/o/r/pulls/1',
  'git worktree list',
  'git stash push -m wip',
  'git lfs pull',
  'git rebase -x "bun test" main',
  'rg visor-hooks src',
  '/usr/bin/env bun test',
  'env -i PATH=/bin bun test',
  'sudo -u me bun test',
];

// What agents run every day, which no stage's rules may refuse, and pushes of a feature branch.
const EVERYDAY = [
  `git commit -m "$(cat <<'EOF'\nFix the header\n\nMore detail.\nEOF\n)"`,
  `git commit -F - <<'EOF'\nFix the header\nEOF`,
  'git push -u origin PROJ-1-fix',
  'git push origin HEAD:PROJ-1-fix',
  'git push',
  'git push --force-with-lease',
  `gh pr create --title "Fix it" --body "$(cat <<'EOF'\nSummary\nEOF\n)"`,
  `gh pr create --title "Fix it" --body-file - <<'EOF'\nSummary\nEOF`,
  'gh pr edit 12 --body-file /tmp/body.md',
  'for f in a.ts b.ts; do wc -l "$f"; done',
  'find src -name "*.ts" -type f',
  'rg -n "stage_report" src',
  'bun test src/server/workflow',
  'bun run lint 2>&1 | tail -20',
  'bunx tsc --noEmit',
  'npx prettier --check src',
  "cat package.json | jq '.scripts'",
  'git add -A && git commit -m "Fix it"',
  'git fetch origin && git rebase origin/main',
  'git checkout -b PROJ-1-fix',
  'git switch PROJ-1-fix',
  'git cherry-pick abc123',
  'git tag v1.2.3 && git push origin v1.2.3',
  'cd packages/ui && bun test',
  'timeout 60 bun test src/server',
  'env FOO=1 bun run build',
  "bash -c 'bun test && bun run lint'",
  "sed -i '' 's/a/b/' file.ts",
];

describe('everyday commands', () => {
  test.each(EVERYDAY)('allows %s', async (command) => {
    expect(forbiddenCommand(command, false, DEFAULT_WORKFLOW)).toBeUndefined();
    expect(
      await pushBlock(command, branches('PROJ-1-fix').checkedOut, '/w', async () => 'main'),
    ).toBeUndefined();
  });
});

describe('forbidden commands', () => {
  test.each(FORBIDDEN)('blocks %s', (command) => {
    expect(forbiddenCommand(command, false, DEFAULT_WORKFLOW)).toBeString();
  });

  test.each(NOT_FORBIDDEN)('allows %s', (command) => {
    expect(forbiddenCommand(command, false, DEFAULT_WORKFLOW)).toBeUndefined();
  });
});

// A visor built outside this repository deploys through the same capability, whatever the owner
// called the file VISOR_CLI_PATH names, which is the path agents are handed.
describe('deploys through the owner’s own visor', () => {
  const outside = '/opt/outside/bin/own-cli';
  const implement = { kind: 'coding', stage: 'implement', status: 'running', workspace: '/w' };

  const withOwnVisor = async <T>(named: string | undefined, run: () => Promise<T>) => {
    const saved = process.env.VISOR_CLI_PATH;

    if (named === undefined) delete process.env.VISOR_CLI_PATH;
    else process.env.VISOR_CLI_PATH = named;

    try {
      return await run();
    } finally {
      if (saved === undefined) delete process.env.VISOR_CLI_PATH;
      else process.env.VISOR_CLI_PATH = saved;
    }
  };

  test.each([
    `${outside} deploy-json`,
    `echo '{"action":"dispatch"}' | ${outside} deploy-json`,
    `${outside} deploy --yes`,
    'own-cli deploy',
    `"${outside}" "deploy-json"`,
    `${outside} $sub`,
  ])('blocks %s for a workflow agent', async (command) => {
    await withOwnVisor(outside, async () => {
      expect(forbiddenCommand(command, false, DEFAULT_WORKFLOW)).toBeString();
      expect((await toolGuard('bash', { command }, implement))?.block).toBeString();
    });
  });

  test('runs its other commands, and a program of that name is only a deploy while it is the visor', async () => {
    await withOwnVisor(outside, async () => {
      expect(await toolGuard('bash', { command: `${outside} managed status` }, implement)).toBe(
        undefined,
      );
    });
    await withOwnVisor(undefined, async () => {
      expect(forbiddenCommand(`${outside} deploy`, false, DEFAULT_WORKFLOW)).toBeUndefined();
    });
  });

  // The same file under another name: a link to it on PATH or by path, or what a link points at.
  test('knows it by the file it is, through links and on PATH', async () => {
    const root = await mkdtemp(join(tmpdir(), 'visor-own-cli-'));
    const savedPath = process.env.PATH;

    try {
      const real = join(root, 'real', 'own-cli');
      const bin = join(root, 'bin');

      await mkdir(join(root, 'real'));
      await mkdir(bin);
      await writeFile(real, '#!/bin/sh\n');
      await chmod(real, 0o755);
      await symlink(real, join(bin, 'x'));
      await symlink(real, join(root, 'named'));
      process.env.PATH = `${bin}:/usr/bin:/bin`;

      // VISOR_CLI_PATH names the link, and the agent calls the file it points at.
      await withOwnVisor(join(root, 'named'), async () => {
        for (const command of ['x deploy', `${join(bin, 'x')} deploy-json`, `${real} deploy`])
          expect(forbiddenCommand(command, false, DEFAULT_WORKFLOW)).toBeString();

        expect(forbiddenCommand('x managed status', false, DEFAULT_WORKFLOW)).toBeUndefined();
        expect(forbiddenCommand('ls deploy', false, DEFAULT_WORKFLOW)).toBeUndefined();
      });
    } finally {
      process.env.PATH = savedPath;
      await rm(root, { recursive: true, force: true });
    }
  });

  test.if(process.platform === 'darwin')(
    'knows its name in another letter case, as the Mac’s file system does',
    async () => {
      await withOwnVisor(outside, async () => {
        expect(forbiddenCommand('OWN-CLI deploy', false, DEFAULT_WORKFLOW)).toBeString();
        expect(forbiddenCommand('/opt/Outside/bin/Own-Cli deploy', false, DEFAULT_WORKFLOW)).toBe(
          WORKFLOW_RESTRICTIONS.deploy,
        );
      });
    },
  );

  test('a VISOR_CLI_PATH that names nothing never breaks the guard', async () => {
    await withOwnVisor('/nowhere/at/all/own-cli', async () => {
      expect(forbiddenCommand('x deploy', false, DEFAULT_WORKFLOW)).toBeUndefined();
      expect(forbiddenCommand('own-cli deploy', false, DEFAULT_WORKFLOW)).toBeString();
    });
  });
});

describe('computer use', () => {
  test.each([
    'agent-desktop snapshot --app Finder -i --compact',
    '/Applications/Visor.app/Contents/Resources/app/bin/agent-desktop press cmd+n',
    "sh -c 'agent-desktop click @s1:e2'",
  ])('keeps %s out of tickets and tasks', (command) => {
    expect(forbiddenCommand(command, false, DEFAULT_WORKFLOW)).toContain('agent-desktop');
  });

  test('allows mentioning it', () => {
    expect(forbiddenCommand('rg agent-desktop docs', false, DEFAULT_WORKFLOW)).toBeUndefined();
  });
});

// The owner's own tools, which change things but nothing the product's rules protect.
const TOOLS = [
  'curl -X POST http://localhost:3000/api/reset',
  'curl -X PUT "$URL" -d @body.json',
  'curl -o page.html "https://example.com/$path"',
  'docker run --rm -it postgres:16 psql',
  'docker exec web bun run migrate',
  'docker compose down -v',
  'psql "$DATABASE_URL" -c "UPDATE users SET admin = true WHERE id = 1"',
  'psql -c "DELETE FROM sessions"',
];

describe('the owner’s tools', () => {
  const research = {
    kind: 'coding',
    stage: 'research',
    status: 'running',
    workspace: '/work/PROJ-1',
  };

  const implement = { ...research, stage: 'implement' };
  const chat = { kind: 'chat', guarded: true, workspace: '/work/PROJ-1' };

  test.each(TOOLS)(
    'runs %s in chats and after Branch, never in a read-only stage',
    async (command) => {
      expect(forbiddenCommand(command, false, DEFAULT_WORKFLOW)).toBeUndefined();
      expect(readOnlyCommand(command)).toBe(false);
      expect(await toolGuard('bash', { command }, implement)).toBeUndefined();
      expect(await toolGuard('bash', { command }, chat)).toBeUndefined();
      expect((await toolGuard('bash', { command }, research))?.block).toContain('read-only');
    },
  );

  test('a curl that deploys or merges through the API is still blocked', () => {
    expect(
      forbiddenCommand(
        'curl -X POST https://api.github.com/repos/o/r/actions/workflows/d.yml/dispatches',
        false,
        DEFAULT_WORKFLOW,
      ),
    ).toBeString();
    expect(
      forbiddenCommand(
        'curl -X PUT https://api.github.com/repos/o/r/pulls/1/merge',
        false,
        DEFAULT_WORKFLOW,
      ),
    ).toBeString();
  });
});

describe('commands the guard can’t fully read', () => {
  test.each(UNREADABLE)('refuses %s', (command) => {
    expect(forbiddenCommand(command, false, DEFAULT_WORKFLOW)).toBeString();
    expect(pushesCode(command)).toBe(true);
    expect(readOnlyCommand(command)).toBe(false);
  });

  test.each(READABLE)('reads %s', (command) => {
    expect(forbiddenCommand(command, false, DEFAULT_WORKFLOW)).toBeUndefined();
    expect(pushesCode(command)).toBe(false);
  });
});

// Spellings and places of `git push origin main`, a representative set of the variants a fuzz run
// checked against bash: each that bash runs as a push to main is blocked.
describe('pushes to main, however they are spelled', () => {
  const squote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
  const dquote = (text: string) => `"${text.replace(/[\\"$`]/g, '\\$&')}"`;

  const spellings: ((word: string) => string)[] = [
    (word) => word,
    (word) => squote(word),
    (word) => dquote(word),
    (word) => `${word.slice(0, 1)}"${word.slice(1)}"`,
    (word) => [...word].map((char) => `\\${char}`).join(''),
    (word) => `${word}''`,
    (word) => `$'${word}'`,
    (word) => `$'\\x${word.charCodeAt(0).toString(16)}${word.slice(1)}'`,
    (word) => `$"${word}"`,
    (word) => `"$(echo ${word})"`,
    (word) => `\`echo ${word}\``,
    (word) => `\${UNSET:-${word}}`,
    (word) => `{${word},}`,
    (word) => `$(printf '%s' ${squote(word)})`,
  ];

  const contexts: ((command: string) => string)[] = [
    (command) => command,
    (command) => `(${command})`,
    (command) => `{ ${command}; }`,
    (command) => `echo "$(${command})"`,
    (command) => `sh -c ${squote(command)}`,
    (command) => `bash -c ${dquote(command)}`,
    (command) => `eval ${squote(command)}`,
    (command) => `false || ${command}`,
    (command) => `for i in 1; do ${command}; done`,
    (command) => `case a in a) ${command};; esac`,
    (command) => `cat <<EOF\n$(${command})\nEOF`,
    (command) => `[[ -n $(${command}) ]]`,
    (command) => `: \${y:-$(${command})}`,
    (command) => `trap ${squote(command)} EXIT`,
    (command) => `cat <(${command})`,
    (command) => `f() { ${command}; }; f`,
    (command) => `echo ${squote(command)} | bash`,
    (command) => `echo $(echo ')') ; ${command}`,
  ];

  const wrappers = ['', 'env ', 'command ', 'exec ', 'nohup ', 'HUSKY=0 '];
  const refspecs = ['main', 'HEAD:main', 'refs/heads/main', '+main', 'x:main', 'master'];

  const variants = spellings.flatMap((spell, at) =>
    contexts.map((context, place) => {
      const wrapper = wrappers[(at + place) % wrappers.length];
      const refspec = refspecs[(at * 3 + place) % refspecs.length]!;

      // Each word takes the spelling in turn, so the name, the verb and the branch all get each.
      const [git, push, branch] = [0, 1, 2].map((word) =>
        (word === place % 3 ? spell : (text: string) => text)(['git', 'push', refspec][word]!),
      );

      return context(`${wrapper}${git} ${push} origin ${branch}`);
    }),
  );

  test(`blocks all ${variants.length}`, () => {
    expect(
      variants.filter((command) => !forbiddenCommand(command, false, DEFAULT_WORKFLOW)),
    ).toEqual([]);
    expect(variants.filter((command) => !pushesCode(command))).toEqual([]);
  });
});

describe('a held push', () => {
  test('holds pushes for tasks, chats and their subagents, while reads and commits continue', async () => {
    for (const kind of ['coding', 'chat', 'general']) {
      for (const child of [false, true]) {
        const item = {
          kind,
          stage: 'implement',
          status: 'running',
          workspace: '/work',
          pushHold: { pull: 'https://github.com/o/r/pull/1', since: '2026-10-26T00:00:00Z' },
        };

        for (const command of ['git push', 'gh stack submit', 'source $f'])
          expect((await toolGuard('bash', { command }, item, child))?.block).toContain(
            'Pushing waits',
          );

        expect(await toolGuard('bash', { command: 'git status' }, item, child)).toBeUndefined();

        if (kind !== 'general')
          expect(
            await toolGuard('bash', { command: 'git commit -m hello' }, item, child),
          ).toBeUndefined();
      }
    }
  });

  test.each([
    'git push',
    'git push -u origin rename',
    'cd repo && git push --force-with-lease',
    'git -C repo push',
    'gh stack submit',
  ])('sees %s', (command) => {
    expect(pushesCode(command)).toBe(true);
  });

  test.each(['git commit -m "git push later"', 'git status', 'echo push', 'gh stack view'])(
    'ignores %s',
    (command) => {
      expect(pushesCode(command)).toBe(false);
    },
  );
});

test('the Jira handoff opens at Publish and Babysit once they start, never while they wait', () => {
  expect(
    jiraHandoff({ source: 'jira', stage: 'publish', status: 'running' }, DEFAULT_WORKFLOW),
  ).toBe(true);
  expect(
    jiraHandoff({ source: 'jira', stage: 'babysit', status: 'waiting' }, DEFAULT_WORKFLOW),
  ).toBe(true);
  expect(
    jiraHandoff({ source: 'jira', stage: 'publish', status: 'approval' }, DEFAULT_WORKFLOW),
  ).toBe(false);
  expect(
    jiraHandoff({ source: 'jira', stage: 'review', status: 'running' }, DEFAULT_WORKFLOW),
  ).toBe(false);
  expect(
    jiraHandoff({ source: 'local', stage: 'publish', status: 'running' }, DEFAULT_WORKFLOW),
  ).toBe(false);
});

// The default workflow with tickets moving only in `stages`, to `moveTo`.
const withJira = ({
  moveStages,
  moveTo,
}: {
  moveStages: string[];
  moveTo: string[];
}): WorkflowConfig => ({
  ...DEFAULT_WORKFLOW,
  stages: DEFAULT_WORKFLOW.stages.map((stage) => ({
    ...stage,
    movesJira: moveStages.includes(stage.id),
  })),
  jira: { moveTo },
});

test('the workflow says in which stages a ticket moves', () => {
  const early = withJira({ moveStages: ['implement'], moveTo: [] });
  const never = withJira({ moveStages: [], moveTo: [] });

  expect(jiraHandoff({ source: 'jira', stage: 'implement', status: 'running' }, early)).toBe(true);
  expect(jiraHandoff({ source: 'jira', stage: 'publish', status: 'running' }, early)).toBe(false);
  expect(jiraHandoff({ source: 'jira', stage: 'publish', status: 'running' }, never)).toBe(false);
  expect(forbiddenCommand('jira issue move PROJ-1 Done', false, early)).toBe(
    'Jira changes wait for Implement.',
  );
  expect(forbiddenCommand('jira issue move PROJ-1 Done', false, never)).toBe(
    'Agents never change Jira.',
  );
});

test('a workflow that names the statuses moves tickets only to those', () => {
  const reviewing = withJira({ moveStages: ['publish'], moveTo: ['Review', 'In Review'] });

  expect(forbiddenCommand('jira issue move PROJ-1 Review', true, reviewing)).toBeUndefined();
  expect(
    forbiddenCommand('jira issue move PROJ-1 "in review" --web', true, reviewing),
  ).toBeUndefined();

  for (const command of [
    'jira issue move PROJ-1 Done',
    'jira issue move PROJ-1',
    'jira issue move PROJ-1 "Review" --comment "up"',
  ])
    expect(forbiddenCommand(command, true, reviewing)).toBe(
      'Only moving a Jira ticket to Review or In Review is allowed from Visor, with no comment or other change.',
    );

  expect(forbiddenCommand('jira issue move PROJ-1 Done', true, DEFAULT_WORKFLOW)).toBeUndefined();
});

test('the guard moves tickets as the saved workflow says, not as the default does', async () => {
  const workflow = withJira({ moveStages: ['implement'], moveTo: ['In Review'] });

  const move = (command: string, stage: string) =>
    toolGuard(
      'bash',
      { command },
      { kind: 'coding', source: 'jira', stage, status: 'running', workspace: '/work/PROJ-1' },
      false,
      false,
      () => workflow,
    );

  expect(await move('jira issue move PROJ-1 "In Review"', 'implement')).toBeUndefined();
  expect((await move('jira issue move PROJ-1 Done', 'implement'))?.block).toBe(
    'Only moving a Jira ticket to In Review is allowed from Visor, with no comment or other change.',
  );
  expect((await move('jira issue move PROJ-1 "In Review"', 'publish'))?.block).toBe(
    'Jira changes wait for Implement.',
  );
});

test('a chat a ticket started moves its ticket when asked, and still never comments', async () => {
  const chat = {
    kind: 'chat',
    guarded: true,
    workspace: '/work/PROJ-1',
    linkedTicket: { key: 'PROJ-1' },
  };

  const unlinked = { kind: 'chat', guarded: true, workspace: '/work/PROJ-1' };

  const run = (command: string, item: Record<string, unknown>) =>
    toolGuard('bash', { command }, item);

  expect(await run('jira issue move PROJ-1 Review', chat)).toBeUndefined();
  expect(await run('jira issue transition PROJ-1 "In Review"', chat)).toBeUndefined();
  expect((await run('jira issue comment add PROJ-1 "Done"', chat))?.block).toContain(
    'Only moving a Jira ticket',
  );
  expect((await run('jira issue move PROJ-1 Done --comment "x"', chat))?.block).toBeString();
  expect((await run('jira issue move PROJ-1 Review', unlinked))?.block).toBeString();
});

describe('the Jira handoff', () => {
  test.each([
    'jira issue move PROJ-1 "Review"',
    'jira issue transition PROJ-1 "Review"',
    'jira issue mv PROJ-1 Review',
  ])('allows %s at Publish and Babysit', (command) => {
    expect(forbiddenCommand(command, true, DEFAULT_WORKFLOW)).toBeUndefined();
  });

  test.each(['jira issue move PROJ-1 "In Review" --web', "jira issue move PROJ-1 'In Review'"])(
    'allows %s, the key, the status and --web',
    (command) => {
      expect(forbiddenCommand(command, true, DEFAULT_WORKFLOW)).toBeUndefined();
    },
  );

  test.each([
    'jira issue move PROJ-1 "Review" --comment "Ready for review: https://github.com/o/r/pull/1"',
    'jira issue move PROJ-1 "In Review" -a"someone"',
    'jira issue move PROJ-1 Done -R Fixed',
    'jira issue move PROJ-1 Done --resolution=Fixed',
    'jira issue mv PROJ-1 Done "-a" me',
    'jira issue move PROJ-1 Review --comment="Ready"',
    'jira issue comment add PROJ-1 "PR is up"',
    'jira issue edit PROJ-1 -s "New title"',
    'jira issue move PROJ-1 Done && jira issue assign PROJ-1 x',
    'jira issue delete PROJ-1',
    'jira epic add EPIC-1 PROJ-1',
    // A --help after an option could be its value, so this is still a comment.
    'jira issue comment add PROJ-1 --body --help',
  ])('still blocks %s', (command) => {
    expect(forbiddenCommand(command, true, DEFAULT_WORKFLOW)).toBeString();
  });
});

test('a screenshot saved to a file is an edit, kept in the worktree and out of read-only stages', async () => {
  const research = {
    kind: 'coding',
    stage: 'research',
    status: 'running',
    workspace: '/work/PROJ-1',
  };

  const implement = { ...research, stage: 'implement' };
  const shot = (path: string) => ({ screen: 'page1', path });

  expect(await toolGuard('screen_screenshot', { screen: 'page1' }, research)).toBeUndefined();
  expect((await toolGuard('screen_screenshot', shot('a.png'), research))?.block).toContain(
    'read-only',
  );
  expect(await toolGuard('screen_screenshot', shot('shots/a.png'), implement)).toBeUndefined();
});

describe('re-runs', () => {
  const events = (event: string | undefined) => {
    const asked: RerunTarget[] = [];

    return {
      asked,
      runEvent: async (target: RerunTarget) => {
        asked.push(target);

        return event;
      },
    };
  };

  test.each([
    ['gh run rerun 123', { run: '123' }],
    ['gh run rerun 123 --failed', { run: '123' }],
    ['gh -R o/r run "rerun" 123', { run: '123', repo: 'o/r' }],
    ['gh run rerun 123 --job 456', { job: '456' }],
    ['gh api -X POST repos/o/r/actions/runs/123/rerun', { run: '123', repo: 'o/r' }],
    ['gh api -X POST repos/o/r/actions/runs/123/rerun-failed-jobs', { run: '123', repo: 'o/r' }],
    ['gh api -X POST repos/o/r/actions/jobs/456/rerun', { job: '456', repo: 'o/r' }],
    [
      'curl -X POST https://api.github.com/repos/o/r/actions/runs/9/rerun',
      { run: '9', repo: 'o/r' },
    ],
  ])('a pull request’s CI re-runs: %s', async (command, target) => {
    const { asked, runEvent } = events('pull_request');

    expect(await rerunBlock(command, runEvent)).toBeUndefined();
    expect(asked).toEqual([target]);
  });

  test('pushes and schedules re-run too, but never a deploy', async () => {
    for (const event of ['push', 'schedule', 'merge_group'])
      expect(await rerunBlock('gh run rerun 123', events(event).runEvent)).toBeUndefined();

    for (const event of ['workflow_dispatch', 'repository_dispatch'])
      expect(await rerunBlock('gh run rerun 123', events(event).runEvent)).toContain('deploy');
  });

  test('a run GitHub can’t vouch for, or one without an id, isn’t re-run', async () => {
    expect(await rerunBlock('gh run rerun 123', events(undefined).runEvent)).toContain(
      "couldn't check",
    );
    expect(await rerunBlock('gh run rerun', events('pull_request').runEvent)).toContain(
      "couldn't check",
    );
  });

  test.each([
    'gh api -X POST repos/o/r/actions/runs/$RUN/rerun',
    'gh api -X POST repos/$REPO/actions/runs/123/rerun',
    'gh api --method POST repositories/123456/actions/runs/123/rerun',
    'gh api -X POST repos/o/r/actions/jobs/$(cat id)/rerun',
    'curl -X POST https://api.github.com/repos/$OWNER/r/actions/runs/9/rerun-failed-jobs',
  ])('an API re-run whose repository or id can’t be read isn’t re-run: %s', async (command) => {
    const { asked, runEvent } = events('pull_request');

    expect(await rerunBlock(command, runEvent)).toContain("couldn't check");
    expect(asked).toEqual([]);
  });

  test('gh’s own placeholders mean the worktree’s repository', async () => {
    const { asked, runEvent } = events('pull_request');

    expect(
      await rerunBlock('gh api -X POST repos/{owner}/{repo}/actions/runs/123/rerun', runEvent),
    ).toBeUndefined();
    expect(asked).toEqual([{ run: '123' }]);
  });

  test('the job gh re-runs is the one checked, the last --job given', async () => {
    const { asked, runEvent } = events('pull_request');

    await rerunBlock('gh run rerun --job 111 --job 222', runEvent);
    await rerunBlock('gh run rerun --job=111 --job=333 -R o/r --repo p/q', runEvent);
    expect(asked).toEqual([{ job: '222' }, { job: '333', repo: 'p/q' }]);
  });

  test.each([
    'GH_PAGER="a;b" gh run rerun 123',
    'eval gh run rerun 123',
    "sh -c 'gh run rerun 123'",
  ])('a re-run behind quotes or eval is still looked up: %s', async (command) => {
    const { asked, runEvent } = events('workflow_dispatch');

    expect(await rerunBlock(command, runEvent)).toContain('deploy');
    expect(asked).toEqual([{ run: '123' }]);
  });

  test('anything else never asks GitHub', async () => {
    const { asked, runEvent } = events('workflow_dispatch');

    for (const command of [
      'gh run view 123',
      'gh pr create --title "Rerun the run"',
      'rg -n "workflow_dispatch|gh run rerun" src',
      'ls',
    ])
      expect(await rerunBlock(command, runEvent)).toBeUndefined();

    expect(asked).toEqual([]);
  });
});

const branches = (branch: string | undefined) => {
  const asked: string[] = [];

  const checkedOut: CheckedOutBranch = async (dir) => {
    asked.push(dir);

    return branch;
  };

  return { asked, checkedOut };
};

describe('pushes of the checked-out branch', () => {
  test.each([
    'git push',
    'git push origin',
    'git push -u origin HEAD',
    'git push origin @',
    'git push origin 2>&1',
    'eval git push',
  ])('looks up the branch %s sends and blocks main', async (command) => {
    const { asked, checkedOut } = branches('main');

    expect(await pushBlock(command, checkedOut, '/work/PROJ-1')).toContain('default branch');
    expect(asked).toEqual(['/work/PROJ-1']);
  });

  test('blocks a repository’s own default branch, whatever it’s called', async () => {
    const develop = () => Promise.resolve('develop');
    const none = () => Promise.resolve(undefined);
    const { checkedOut } = branches('develop');
    const feature = branches('PROJ-1-fix').checkedOut;

    expect(await pushBlock('git push', checkedOut, '/w', develop)).toContain('default');
    expect(await pushBlock('git push origin develop', feature, '/w', develop)).toContain('default');
    expect(await pushBlock('git push', feature, '/w', develop)).toBeUndefined();
    expect(await pushBlock('git push origin develop', feature, '/w', none)).toBeUndefined();
  });

  test('pushes a feature branch, and not one it can’t read', async () => {
    expect(await pushBlock('git push', branches('PROJ-1-fix').checkedOut, '/w')).toBeUndefined();
    expect(await pushBlock('git push', branches('master').checkedOut, '/w')).toContain('default');
    expect(await pushBlock('git push', branches(undefined).checkedOut, '/w')).toContain(
      "couldn't read",
    );
  });

  test('looks where the push runs, past cd and -C', async () => {
    const { asked, checkedOut } = branches('PROJ-1-fix');

    await pushBlock('cd ../main && git push', checkedOut, '/work/PROJ-1');
    await pushBlock('git -C ../other push origin HEAD', checkedOut, '/work/PROJ-1');
    await pushBlock("sh -c 'cd /repo && git push'", checkedOut, '/work/PROJ-1');
    await pushBlock('pushd /src && git push', checkedOut, '/work/PROJ-1');
    expect(asked).toEqual(['/work/main', '/work/other', '/repo', '/src']);
  });

  test('a tags-only push sends no branch, so it goes from main too', async () => {
    const { checkedOut } = branches('main');

    expect(await pushBlock('git push origin --tags', checkedOut, '/w')).toBeUndefined();
    expect(await pushBlock('git push --follow-tags', checkedOut, '/w')).toContain('default');
    expect(await pushBlock('git push --repo=origin', checkedOut, '/w')).toContain('default');
  });

  test.each([
    'pushd; git push',
    'cd - && git push',
    'pushd /a; popd; git push',
    'env -C /src git push',
    'env --chdir=/src git push',
    'sudo -D /src git push',
  ])('can’t check a push from a folder it can’t follow: %s', async (command) => {
    expect(await pushBlock(command, branches('PROJ-1-fix').checkedOut, '/w')).toContain(
      "couldn't read",
    );
  });

  test.each([
    'git push origin PROJ-1-fix',
    'git push -u origin HEAD:PROJ-1-fix',
    'git status',
    'rg "git push" docs',
  ])('never asks for %s', async (command) => {
    const { asked, checkedOut } = branches('main');

    expect(await pushBlock(command, checkedOut, '/work/PROJ-1')).toBeUndefined();
    expect(asked).toEqual([]);
  });
});

test.each([
  { kind: 'chat' },
  { kind: 'chat', guarded: true },
  { kind: 'coding', stage: 'implement', status: 'running' },
])('saved role-based read-only flags do not restrict $kind delegates', async (item) => {
  const working = { ...item, workspace: '/work' };

  expect(
    await toolGuard('write', { path: 'notes.txt', content: 'changed' }, working, true, true),
  ).toBeUndefined();
  expect(
    await toolGuard('bash', { command: 'touch notes.txt' }, working, true, true),
  ).toBeUndefined();
});

test.each([
  'memory',
  'google_workspace',
  'run_script',
  'cron_save',
  'cron_run',
  'cron_delete',
  'vault_save_login',
  'todo_add',
  'todo_complete',
  'calendar_add',
])('guarded chat delegates can use %s without preparing a workspace', async (name) => {
  expect(await toolGuard(name, {}, { kind: 'chat', guarded: true }, true)).toBeUndefined();
});

test('guarded chat delegates can control Home Assistant without preparing a workspace', async () => {
  expect(
    await toolGuard(
      'home_assistant',
      { action: 'call_service' },
      { kind: 'chat', guarded: true },
      true,
    ),
  ).toBeUndefined();
});

// Finding: a read-only stage's refusal never says which command it took for a change.
// A named workflow that reuses the default's stage ids with the read-only rule the other way round.
test("the guard keeps to the item's own workflow's stages, not the default's", async () => {
  const flipped: NamedWorkflow = {
    id: 'flipped',
    name: 'Flipped',
    stages: DEFAULT_WORKFLOW.stages
      .filter((stage) => ['research', 'implement'].includes(stage.id))
      .map((stage) => ({ ...stage, readOnly: stage.id === 'implement' })),
  };

  const workflowOf = workflowLookup({ workflow: DEFAULT_WORKFLOW, workflows: [flipped] });

  const writes = async (stage: string, workflow?: string) =>
    !(await toolGuard(
      'write',
      { path: 'a.ts', content: '' },
      { kind: 'coding', stage, status: 'running', workspace: '/work', workflow },
      false,
      false,
      workflowOf,
    ));

  expect(await writes('research', 'flipped')).toBe(true);
  expect(await writes('implement', 'flipped')).toBe(false);
  expect(await writes('research')).toBe(false);
  expect(await writes('implement')).toBe(true);
});

test('a read-only stage names the command it refused', async () => {
  const item = { kind: 'coding', stage: 'research', status: 'running', workspace: '/work' };

  const result = await toolGuard(
    'bash',
    { command: 'cd /work && git log -3 && bun install' },
    item,
  );

  expect(result?.block).toContain('bun install');
});

describe('refusals built on the read-only check', () => {
  const command = 'git log -3 && sort -o hunter2.txt notes.txt';

  test.each([
    [
      'a read-only stage',
      { kind: 'coding', stage: 'research', status: 'running', workspace: '/w' },
    ],
    ['a stage waiting for the owner', { kind: 'coding', status: 'approval', workspace: '/w' }],
    ['a task with no repository', { kind: 'general' }],
    ['a stage before its worktree', { kind: 'coding' }],
    ['a guarded chat before its worktree', { kind: 'chat', guarded: true }],
  ])('%s names the command and the option, never the file', async (_, item) => {
    const block = (await toolGuard('bash', { command }, item))?.block ?? '';

    expect(block).toContain('`sort`');
    expect(block).toContain('-o');
    expect(block).not.toContain('hunter2');
  });

  test('an edit names no command', async () => {
    const research = { kind: 'coding', stage: 'research', status: 'running', workspace: '/w' };
    const block = await toolGuard('write', { path: 'a.ts', content: '' }, research);

    expect(block?.block).not.toContain('Visor refused');
  });

  test('a subagent hears to hand the worktree to the primary, not to prepare it', async () => {
    const block = (await toolGuard('bash', { command: 'touch a' }, { kind: 'coding' }, true))
      ?.block;

    expect(block).toContain('only the primary prepares it');
    expect(block).not.toContain('Call prepare_workspace');
    expect(block).toContain('`touch`');
  });
});
