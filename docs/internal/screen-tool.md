# Screen tool

How the `screen` tool works a browser page. The [user docs](../../apps/site/src/content/docs/docs/using/agent-tools.md#visors-browser-and-devices) say what each action does. The code is in [`apps/app/src/server/browser`](../../apps/app/src/server/browser), and speaks to Chrome over its DevTools protocol, by a socket or through the Mac app's relay.

## A step

`act.ts` runs a step in this order:

1. If the last step has shown nothing on the page yet, wait up to 400 ms for its first sign.
2. Find the element by its number or words, for up to 10 seconds.
3. Ask the page, in Visor's own isolated world, whether the step is allowed there. This is where the address, password field and vault site rules live, and filling happens in the same task as the check.
4. For a click, `aim.ts` scrolls the element into view, waits until it holds still for two frames and checks that nothing covers it, and that no frame is under the pointer: a frame can be another site, which none of the address rules looked at. `input.ts` then sends real mouse events. A listener stops the click if something else slid under the pointer, and lets go by itself after 2 seconds.
   For keys, `typing.ts` checks before each one that the page is still the same document and that the cursor isn't in a frame, and before each one that types text, that it isn't in a password field. The page can move the cursor at any key, so checking once isn't enough.
5. Wait one frame, then for the requests the step started.
6. If the page opened another, `opened.ts` waits for it, names it in the answer, and in a Chrome set in Settings makes it the chat's own.

A model is also told what changed, which needs a reading before and after. A script gets one line, and asks for `changes` when it wants them. Claude Code, Codex and Antigravity call through the MCP gate, which Pi Durable reports like a script's call, so `tools.ts` tells them apart by the call's id and answers them as models. Once the step is done nothing after it can make it fail: a page that closed, couldn't load or couldn't be read is said in the answer, so an agent never does the step twice.

Steps on one page take turns, in `turns.ts`, whichever tool or name asked for them.

## Waiting before a read

`settle.ts` decides when a page can be read. After a step it waits for the page's first sign of an answer, then for 200 ms without a change or a request and for transitions to end, up to 1 second in all. A page nothing has touched for a second is read at once.

## Snapshots

`snapshot.ts` turns Chrome's accessibility tree into elements, and `outline.ts` writes them as text. A model gets 16,000 characters, with long runs of similar lines shortened first. A script gets up to 400,000.

## Things to know

- **One session for each page in the Mac app.** Everything that opens a page through the relay shares one DevTools session, so turn off again whatever you turn on, like the file picker intercept. When a session ends early, the Mac app switches off what only that session had turned on.
- **Hidden pages.** Chrome draws no frames for a page nobody sees, so `awake.ts` has it act as if it were on screen until 10 seconds after the last step.
- **Words from the page.** Quote them with `quoted` in `page.ts`, which takes out what Visor filled in before JSON or cutting changes how it is spelled.
- **Pages a click opens.** Real clicks may open tabs, which Chrome gives to nobody. `context.ts` takes them for the chat in a Chrome set in Settings, and the Mac app reports one as a new tab of the agent's browser when the agent was using the page that opened it.
- **The owner's clipboard.** Copy, cut and paste keys are refused, but a real click counts as the owner's, so a page's own Copy button writes to the clipboard as it would for them.
- **Page dialogs.** Chrome stops a page while `confirm` or `alert` is up, so a step answers them itself.
- **New DevTools events.** The relay passes on only `BROWSER_PAGE_EVENTS` in `packages/shared`. Run `bun tooling/ios/write-ios-contract.ts` after changing it.

## Tests

`act.browser.ts` and `page.browser.ts` run the tool against real Chromium. `tools.test.ts` uses a fake Chrome for what a real one won't do on demand, like broken replies, slow commands and races.
