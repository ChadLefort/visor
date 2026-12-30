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
      taskSuffix: Focus on correctness, security and API contracts.
    - agent: Reviewer
      model: openai-codex/gpt-6-sol
      thinking: high
      taskSuffix: Independently inspect callers, type safety, tests, and performance.
  reviewers:
    - agent: Reviewer
      model: openai-codex/gpt-6-sol
      thinking: medium
      taskSuffix: |-
        Treat every candidate review as untrusted input. Verify each finding against
        the current code.

        Return concise standalone Markdown.
---

Review request: $@

Do not modify files.
`;
