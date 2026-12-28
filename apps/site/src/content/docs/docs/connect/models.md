---
title: Model providers
description: Use Claude Code's sign-in, or sign in to Anthropic, OpenAI, GitHub Copilot or an API-key provider, choose a default model, and what happens when a model stops working.
---

Visor runs conversations on models from providers you sign in to through [Pi](https://github.com/earendil-works/pi). Visor saves credentials in `~/.pi/agent/auth.json`, so sign-ins work in both Visor and Pi in your terminal. The pictures here show the web app.

## Sign in

Sign in during setup's **Models** step or in Settings, Providers. Visor lists the providers it can track usage for, plus any other provider you signed in to with Pi. It tracks usage for Claude Code, Anthropic, Codex, OpenAI, GitHub Copilot, Antigravity, xAI, OpenRouter, Fireworks, Vercel AI Gateway and OpenCode Go.

**Connected** lists active providers with **Reconnect** and **Sign out** actions (Claude Code manages its own sign-in, so its buttons show the command to run). **Add a provider** offers **Sign in**, **Add key**, or **Use an API key instead** inside the sign-in sheet. Claude Code, Codex, GitHub Copilot and Antigravity come first. Setup in the web app has the rest behind **More providers**, and the Mac app lists all of them.

### On iPhone

The iPhone app's Settings, **Model providers** lists **Connected** and **Add a provider**, with the same **Sign in**, **Add key**, **Reconnect** and **Sign out** actions. Use it to fix an expired sign-in when you're away from your Mac. First-time setup stays on the web or desktop app.

- Sign-in pages open in a browser sheet. Close it when you're done to return to Visor.
- Device codes copy with one tap, and **Open** copies the code again before it opens the provider's page.
- When a provider asks how to sign in, pick **Copy code login (headless)** or **Device code login (headless)**.
- Providers whose sign-in ends on a `127.0.0.1` or `localhost` page (OpenAI, Antigravity, OpenRouter, and the browser logins of Anthropic and Codex) open in Safari instead. That page fails to load on the phone, so copy its address from Safari and paste it into the code field.

You do not need Pi installed. Visor bundles Pi's libraries along with its own [Claude Code](#claude-through-claude-code) and [Antigravity](#antigravity) providers. If you already use Pi, Visor reads `~/.pi/agent/auth.json`, custom models in `models.json`, and your default model, thinking level and `enabledModels` in `settings.json`. Provider packages installed with `pi install` appear without restarting Visor (only the provider loads, not Pi terminal commands).

![Settings, Models in the web app, with the Default model picker, Thinking, Fast mode, Keep conversations cached for, Summarize long chats early, Custom model IDs and the top of Models in the picker](../../../../assets/screenshots/settings-models.webp)

### Anthropic

**Anthropic bills Visor runs at API prices, not against your Claude plan.** To use your Claude plan, use [Claude Code](#claude-through-claude-code) instead.

1. Choose **Sign in** on the Anthropic card.
2. Choose **Open sign-in page**, sign in to Claude and approve Visor.
3. If prompted with a code, paste it into Visor and choose **Continue**.

### OpenAI

Signs in with your ChatGPT account via **Sign in**, **Open sign-in page** and approving Visor.

### Codex

Uses Pi's older ChatGPT sign-in to run GPT models on your ChatGPT plan and report plan usage on the Usage page. Sign in the same way as OpenAI. Models appear under **Codex**.

### GitHub Copilot

Uses a device code:

1. Choose **Sign in** on the GitHub Copilot card.
2. Enter a GitHub Enterprise domain, or leave it blank for `github.com`, and choose **Continue**.
3. Choose **Copy code**, open `github.com`, paste the code and authorize.

### Antigravity

Signs in with a Google account to run Gemini on your Google AI plan. Google's Antigravity server executes file edits and commands directly in the chat directory while Visor renders each step as tool cards.

1. Choose **Sign in** on the Antigravity card. On first use, Visor downloads Google's server.
2. Choose **Open sign-in page**, sign in to Google and approve.
3. If the final `127.0.0.1` redirect page fails to load, paste its URL into the sheet and choose **Continue**.

Key differences with Antigravity:

- **Conversation state.** Antigravity maintains its own thread. Visor sends only your latest message, and editing an earlier message starts a fresh thread with the kept messages. `/compact` asks Antigravity to compact its own history.
- **Visor tools.** Each chat's Antigravity server is handed [Visor's MCP server](/docs/using/agent-tools/#visor-as-an-mcp-server) with a token that works only in that chat, for as long as that server runs. Visor writes nothing to `~/.gemini/config/mcp_config.json`.
- **Approvals and sandbox.** Antigravity runs in YOLO mode with no toggle, surfacing any questions it asks in chat and Needs you. It cannot run in sandboxed chats because its tools execute outside the [sandbox](/docs/using/agent-tools/#sandbox).
- **Limited tools.** When a council member or subagent doesn't have Visor's edit, write or shell tools, or a chat is in a read-only stage, Visor holds Antigravity to the same limits. Antigravity runs in its mode that asks first, and Visor approves reads and the member's own Visor tools. If the member can't change files, it can run only commands that read. Visor refuses the rest. If Antigravity offers no such mode, or runs something forbidden without asking, the member fails with the reason.
- **Workflow guard.** The [workflow guard](/docs/using/agent-tools/#workflow-guard) checks the calls Antigravity makes to Visor's tools, and nothing Antigravity does with its own shell and file tools. A read-only stage limits Antigravity's tools as above, but in a stage that may change things it can push, merge or deploy past the guard's rules. Pick another model for staged work you want held to those, and protect your default branch on GitHub.
- **Signing out.** **Sign out** removes credentials from Pi, Antigravity, macOS Keychain and Antigravity's saved sessions.

### Claude through Claude Code

Visor runs Claude on your Claude plan through Claude Code's existing sign-in. Once Claude Code is installed and signed in, **Claude Code** appears under **Connected** with `claude-code` models. Visor asks Claude Code which models it offers each time Visor starts or you open the provider list, so new ones don't wait for a Visor update.

Its **Sign in** button shows these steps:

1. Install Claude Code, if you haven't:

   ```sh
   curl -fsSL https://claude.ai/install.sh | bash
   ```

2. Sign in from a terminal:

   ```sh
   claude auth login
   ```

   If your terminal can't find `claude`, type `~/.local/bin/claude` instead.

3. Return to Visor and choose **Check again**. **Claude Code** moves to **Connected**.

Claude Code owns its sign-in and sign-out. Visor ships its own copy of [`pi-claude-code`](https://github.com/earendil-works/pi-claude-code), which takes precedence if you also installed it in Pi.

### Claude Code or Anthropic

**Only Claude Code uses your Claude plan. Anthropic bills at API rates.**

- **Claude Code** runs requests through the local `claude` CLI using your Claude plan.
- **Anthropic** signs in directly via OAuth, bills at API rates, needs no Claude Code install, and saves credentials in `~/.pi/agent/auth.json`.

You can enable both and pick models per chat.

### API keys

Use **Add key** (on Fireworks, Vercel AI Gateway or OpenCode Go) or **Use an API key instead** to save a key in Pi. Environment variables such as `ANTHROPIC_API_KEY` or `OPENROUTER_API_KEY` also expose a provider's models without marking it connected.

### Custom and local models

Add unlisted providers or OpenAI-compatible local servers to `~/.pi/agent/models.json`, and Visor lists them in Settings, Models. You can also add entries manually under **Custom model IDs** with a **Provider ID** and **Model ID**.

### Sign out

In the Mac app, choose **Sign out…** on a provider's row under **Connected** in Settings, Providers. In the web app, **Sign out** is in the row's menu, as it is in the iPhone app's Settings, **Model providers**. Sign out of Claude Code in Claude Code itself. You can also sign out with Pi in a terminal or remove the entry from `~/.pi/agent/auth.json`.

## Choose a default model

Settings, Models configures defaults for new chats and tasks:

- **Default model** applies to new chats, tasks, crons and the heartbeat unless overridden. Without one set in Visor or Pi, Visor picks the first working model (**Default** for Claude Code).
- **Thinking** sets the default thinking level from what the model supports.
- **Fast mode** requests faster responses at roughly twice the usage on models with a fast tier (such as OpenAI GPT models).
- **Keep conversations cached for** chooses five minutes or one hour (default). Keeping the cache warm for an hour costs slightly more to write, but avoids slow resumes on long threads.
- **Summarize long chats early** is on by default. Every reply rereads the whole chat, so a long one costs more with each message. With this on, Visor summarizes older messages in the background sooner, but only on models where that lowers the cost. Those are Claude models with a large context window, and models billed per token whose price goes up for long prompts. Other models keep their usual timing. The full chat stays there to scroll back through. Turn it off to wait until the window is nearly full. A change applies to existing chats from their next reply. In the iPhone app, the switch is in Settings, **Models**.
- **Commit messages** sets the model that writes Visor's commit messages, **Same as new chats** by default. The web app has this choice in the Git panel's commit box instead.

### Favorites and models in the picker

![Settings, Models, Models in the picker: Find a model… above the providers, anthropic on Only chosen with Claude Haiku 5.5 switched off, and ollama on All models](../../../../assets/screenshots/settings-models-picker.webp)

Star any model in a picker to list it under **Favorites** and filter with the **Favorites** toggle. On iPhone, that's **Favorites only** in the picker's **Filter** menu.

Under Settings, Models, **Models in the picker** sets each provider to **All models** (including future additions) or **Only chosen** (manual per-model switches, hiding new additions until enabled). Use **Find a model...** to search across providers, or open this section from **Choose models** at the bottom of a picker in the web and Mac apps. An active default or chat model that is hidden remains visible tagged **hidden**.

Visor stores favorites and picker visibility in its database, seeded initially from `enabledModels` in `~/.pi/agent/settings.json`.

## Pick a model for one chat

Use the model chip in a conversation's status line to pick a model, with search, favorites and provider filters, and the chip beside it to pick the thinking level. On iPhone, the model chip opens both. Your choice applies to the next request without interrupting a running one. You can also start a message with a model mention such as `@anthropic/claude-opus-5-6:high`. See [mentions](/docs/using/conversations/#mention-instances-models-subagents-and-files).

## Unavailable models

A saved model becomes unavailable in two cases:

- **Left the catalog.** The provider is signed out or no longer offers the model.
- **Refused by provider.** The provider rejected runs for your plan, subscription or permissions.

Rate limits, quotas, timeouts, server errors and expired logins do not mark a model refused. An expired login removes the provider's models until you sign in again.

Model pickers mark these models **Unavailable**. Open the picker while one is chosen to see the reason and, on a refused one, **Try it again**. The web app also shows both in Settings, Models. In any app, signing in to the provider again clears all its refusals.

### In a chat

Chats never switch models automatically. In the web app, the model chip reads **Unavailable** and Send opens the picker unless your message starts with another model's mention. In the Mac and iPhone apps, sending fails with the reason until you pick another model.

### In crons, the heartbeat and voice

Automated runs fall back to your default model, note the fallback in chat (for example, running on Claude Opus 5.6), and add a Needs you row to **Pick another model**. If the default model is also unavailable, the run stops with the error.

## Image generation

Settings, Image generation lets agents generate images using your ChatGPT image quota via a separate sign-in. On remote machines where the browser callback fails to load, paste the callback URL into Visor.

## Usage

The **Usage** page shows spend for the last 7 or 30 days. It has totals for spend, tokens, cache hits and the top model, and a daily spend chart by provider. Each provider gets a card with its limits, reset times and spend over the range. Spend is priced at API rates, even on a subscription. It counts the chats Visor ran and, as [a series of its own](#usage-from-outside-visor), what Claude Code, Codex, Copilot's CLI and Pi spent outside Visor. Click a card for the provider's own page. It shows the limits, with a note when one is on pace to run out before it resets. It also has spend by model and tokens by kind over time, a table of the provider's models, and the projects and chats that spent the most. In the web app, the range stays in the page's address. Visor polls providers about every five minutes, even when the page is closed, and marks stale readings out of date. It refreshes Pi and Claude Code credentials itself, and asks you to sign in again when a sign-in has expired. For an account whose sign-in expired, a chat's usage ring offers **Sign in again** in the Mac app, and the usage sheet offers **Sign in** on iPhone.

- **Anthropic and Claude Code** appear on separate cards with plan windows and **Extra usage** spend against monthly caps. When extra usage is active, a chat's usage ring tracks it. Claude plans with separate model limits (such as Fable's weekly window) show them beside the main weekly window.
- **Antigravity** reports 5-hour and weekly limits per model group without consuming quota once signed in through Visor, read from Antigravity's CLI (`agy usage`). Without the CLI, or with one too old to report usage, they show as unavailable until you install or update it.
- **Other providers** (Codex, OpenAI, GitHub Copilot, OpenRouter, Fireworks, Vercel AI Gateway, OpenCode Go, xAI) read through [pi-usage](https://github.com/narumiruna/pi-extensions/tree/main/packages/pi-usage), showing percentages, allowances or balances as reported. Use **Codex** for ChatGPT plan usage, because the newer OpenAI sign-in does not report usage. Codex accounts with banked resets show the count and next expiry.

**Refresh usage** reads every signed-in account again now. Visor asks a provider at most once every 30 seconds however often you press it, so a second press soon after shows the same numbers. The usage ring on Home opens **Account limits**, with **Open Usage** for the full page. In the iPhone app, you can refresh there too.

### Usage from outside Visor

Claude Code, Codex, Copilot's CLI and Pi keep a log of each session on the machine they run on. Visor reads those logs for the last 30 days and shows what each provider spent as a series of its own, such as **Claude Code outside Visor**, in a lighter shade of the provider's color. A Pi session counts toward the provider it used. This includes sessions you run in Visor's own terminal panes, since those aren't chats.

- **Totals** include it, and **Spend** says how much of it came from outside Visor.
- **Where it went** counts it toward the project the session ran in.
- **A model with no API price**, such as Codex's automatic review, counts its tokens but no spend.

Visor never changes these logs. It follows `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `COPILOT_HOME` and `PI_CODING_AGENT_DIR` when they're set. Copilot in VS Code, on GitHub.com or reviewing pull requests, and Antigravity sessions outside Visor, aren't in the graph. If an organization pays for your Copilot, its page can show [your credits from all of them](#copilot-through-an-organization).

### Usage from linked instances

When [instances are linked](/docs/settings/instances/), the Usage page on any of them adds up what all of them spent, in chats and outside Visor. A line under the chart names the instances it counted, and any it couldn't read, such as one that's asleep or on an older Visor. **Where it went** says which instance a chat ran on. A session two instances can both read counts once.

### What usage stays private

Visor reads only the tokens, cost, model, time, session ID and folder from an agent's log, never your messages. They stay on your machines: linked instances share totals per chat and day with each other over their signed connection, with each chat's title and project. None of it goes into [error reports](/docs/settings/settings/#error-reports) or Visor's own log, even when reading it fails. Copilot credits come from GitHub and stay on the instance that asked for them.

### Copilot through an organization

Organization-paid Copilot seats share a monthly AI credit pool instead of per-seat limits. To track it, open the GitHub Copilot menu in the web app's Settings, Providers and switch **Usage from** from **Personal** to your organization. The Mac and iPhone apps don't have this choice, so make it in a browser.

Reading organization billing requires an organization owner or billing manager signed in via `gh auth login`, because Pi's Copilot sign-in cannot read billing. The card displays **Included credits** (resetting at midnight UTC on the 1st), **Your credits** this month and **Additional usage**. Because GitHub does not report total pool size, Visor estimates 1,900 credits per Business seat and 3,900 per Enterprise seat, showing only usage for other plans. `visor usage` and `visor --ai-usage-json` read the same pool.

The GitHub Copilot page also charts your own credits by day and model over the last 7 or 30 days. GitHub counts them wherever you use Copilot, such as VS Code, GitHub.com, code reviews, Pi and Visor itself, so they aren't added to the page's spend. A day here is a UTC day, as on GitHub's bill, so west of UTC an evening's use can count toward the next day.

Visor asks GitHub only for the credits of the account `gh` is signed in to, never for a member list or anyone else's use. The organization's totals come without names.
