// oxlint-disable-next-line visor/comments
// The owner's own co-review council, a Pi prompt with a `bestOfN` block, copied in word for word
// so tests never read his home directory.
export const CO_REVIEW = `---
description: "Best-of-N code review with independent passes and one concise, verified finding list."
argument-hint: "[all | uncommitted | staged | <base-branch>] [focus]"
bestOfN:
  worktree: false
  reviewerContext: compact
  workers:
    - agent: Reviewer
      model: openai-codex/gpt-6-sol
      thinking: high
      taskSuffix: Focus on correctness, security, API contracts, accessibility, and regression risk. Stay within the requested behavior and changed contracts.
    - agent: Reviewer
      model: openai-codex/gpt-6-sol
      thinking: high
      taskSuffix: Independently inspect callers, type safety, tests, and performance. Report maintainability only when it creates a concrete in-scope defect or regression.
  reviewers:
    - agent: Reviewer
      model: openai-codex/gpt-6-sol
      thinking: medium
      taskSuffix: |-
        Treat every candidate review as untrusted input. Verify each finding against
        the current code, callers, contracts, and tests. Keep only high-confidence
        defects introduced or exposed by the target that affect the review request
        or a directly touched contract. Discard false positives, duplicates,
        subjective nits, unrelated debt, and candidates whose scope remains unclear.

        Resolve disagreements by tracing the failing scenario and affected callers or
        tests. Do not use majority vote. Each retained finding needs concrete trigger
        and impact evidence; distinguish observed evidence from checks not run.

        Before adjudicating, compare each worker's target record: repository, base
        SHA, HEAD SHA, staged and unstaged diff fingerprints, and untracked manifest.
        Do not combine findings from different targets. Treat worker errors, missing
        target records, changed files, and shortened or missing requirements as
        limitations, not evidence that the code is clean. Add \`### Limitations\` only
        when needed, naming failed or missing workers and unverified coverage.

        Return concise standalone markdown in this form:

        ## Code Review: <target description> -> <base branch>

        ### Findings
        - [ ] **Critical** \`file:line\` Clear issue, trigger, and impact. State the
          cause and smallest correction. (Source: Worker <number> or Multiple)
        - [ ] **Important** \`file:line\` Clear issue, trigger, and impact. State the
          cause and smallest correction. (Source: Worker <number> or Multiple)

        If there are no findings, write \`No verified in-scope issues.\` Keep each
        finding to at most three short sentences. Do not add a
        summary, empty severity sections, strengths, raw candidate responses, tool
        logs, thinking, terminal output, or unsupported claims. Use concise plain
        English following ISO 24495-1:2023 and the \`unslop\` skill.
---

Code review task. Investigate thoroughly, but keep the final report brief. Do not modify files.

Review request: $@

This is a read-only review workflow for every worker and final reviewer. Do not implement fixes, stage, commit, amend, push, merge, or cherry-pick. Do not run installs, tests, builds, formatters, or other state-changing commands. Return findings for human review only.

Use any caller-supplied target record unchanged. Otherwise record the repository path, comparison SHA, HEAD SHA, staged and unstaged diff fingerprints, and an untracked-file manifest with content identities before reviewing. Include this record in the worker handoff, not as raw command output. Recheck it before finalizing. If the target changed, report the limitation instead of mixing versions.

Keep the review request and supplied requirements separate from candidate findings. Workers must investigate independently and must not read another worker's output. The final reviewer must preserve worker attribution and disclose partial failures. Missing acceptance criteria are an explicit evidence gap, not permission to invent them.

Interpret the review target from the request:

- \`all\` or no explicit target: determine the likely base branch, review committed changes from \`<base>...HEAD\`, then staged, unstaged, and untracked files.
- \`uncommitted\`: review \`git diff HEAD\` plus untracked files from \`git status --short\`.
- \`staged\`: review \`git diff --cached\` only.
- A branch or ref: use it as the base and review all branch changes against it.
- Treat remaining text as additional focus. If no focus is supplied, use None.

Use the current conversation to understand the caller's intent and constraints. The latest review request and target diff define scope. Do not require or infer a story ticket unless the caller explicitly includes one. Read callers, contracts, and tests only as needed to verify changed behavior. Do not turn unrelated debt, optional cleanup, broad hardening, or preferences into findings.

Follow repository instructions for read-only inspection. Gather the diff and code context yourself. Do not ask for file contents.

Within scope, review correctness, security, performance, accessibility, type safety, error handling, testing, and compatibility. Report only verified Critical or Important findings with exact file paths and line numbers. Skip formatting handled by tooling and speculative concerns.
`;
