---
title: Model providers
description: Use Claude Code's sign-in, or sign in to Anthropic, OpenAI, GitHub Copilot or an API-key provider, choose a default model, and what happens when a model stops working.
---

Visor runs every conversation on a model from a provider you sign in to. The list of providers and models comes from [Pi](https://github.com/earendil-works/pi), the agent under Visor, so it grows as Pi adds providers. Visor saves sign-ins in Pi's `~/.pi/agent/auth.json`, the same file Pi uses in your terminal, so a sign-in made in either works in both.

## Sign in

Sign in during setup's **Models** step, or in Settings, Providers. Visor offers the providers it can show usage for: Claude Code, Anthropic, Codex, OpenAI, GitHub Copilot, Antigravity, xAI, OpenRouter, Fireworks, Vercel AI Gateway and OpenCode Go. Another provider you signed in to with Pi still shows, so you can sign out of it. Its models keep working in the pickers and chats like any other.

Both pages list what you're signed in to under **Connected**, with the account when Visor knows it, and a menu to **Reconnect** or **Sign out** of a sign-in or key saved in Pi. Claude Code keeps its own sign-in, so sign out of it in Claude Code. The rest are under **Add a provider**, each with **Sign in**, or **Add key** for one that only takes an API key. Either opens a sheet to finish in. A provider that takes both shows **Use an API key instead** in its sheet. Setup shows Claude Code, Codex, GitHub Copilot and Antigravity first, and **More providers** shows the rest. Settings, Providers shows them all. Settings, Models picks models but doesn't sign in.

You don't need Pi installed. Visor brings its own copy of Pi's libraries, which doesn't include Pi's terminal app, and its own copies of the [Claude Code](#claude-through-claude-code) and [Antigravity](#antigravity) providers. If you already use Pi, Visor picks up what it has set up. That's your sign-ins and keys in `~/.pi/agent/auth.json`, custom models in `models.json`, and the default model, thinking level and `enabledModels` in `settings.json`. Providers you signed in to with Pi show under **Connected** straight away.

A Pi package that adds a provider works in Visor too. Install it with `pi install`, and its models show in Visor without a restart. Visor loads only the part of a package that adds a provider, not its commands or anything else it does in Pi's terminal app.

![Settings, Models, with the Default model picker, Thinking, Fast mode, Keep conversations cached for, Custom model IDs and the top of Models in the picker](../../../../assets/screenshots/settings-models.webp)

**Sign in** opens a sheet titled **Sign in to** and the provider's name. It walks you through the provider's own method. While it waits, **Cancel** stops it. When it's done, the sheet closes and the provider moves up to **Connected**. If it fails, the sheet shows the provider's message, or "Sign-in failed.", with **Try again**.

### Anthropic

**Anthropic bills what Visor runs at API prices, not against your Claude plan.** You still sign in with your Claude account. To run Claude on your plan, use [Claude Code](#claude-through-claude-code) instead. The Anthropic card in setup says the same.

1. Choose **Sign in** on the Anthropic card.
2. Choose **Open sign-in page**, sign in to Claude and approve Visor.
3. If the page gives you a code, paste it into the field Visor shows and choose **Continue**.

### OpenAI

Signs in with your ChatGPT account, the same way: **Sign in**, **Open sign-in page**, approve Visor.

### Codex

Pi's older ChatGPT sign-in, the one Codex uses. It runs the same GPT models on your ChatGPT plan, and it's the one whose plan usage shows on the Usage page. Sign in the same way as OpenAI. Its models show in the pickers under **Codex**.

### GitHub Copilot

Uses a device code.

1. Choose **Sign in** on the GitHub Copilot card.
2. Visor asks for a GitHub Enterprise domain. Leave it blank for github.com and choose **Continue**.
3. Choose **Copy code**, then **Open github.com**, paste the code and authorize.

### Antigravity

Signs in with a Google account and runs Gemini models on its Google AI plan. In a chat, Antigravity is the agent: it runs Google's own Antigravity server, which reads and edits files and runs commands with its own tools in the chat's folder. Visor sends it only the message that started the turn, and shows what it does in the chat as it goes, on the same cards Visor's own tools use: commands with their output, file edits as diffs, reads, searches and web pages, and its plan as a checklist.

1. Choose **Sign in** on the Antigravity card. The first time, Visor downloads Google's server, a large file, and the sheet shows its progress.
2. Choose **Open sign-in page**, sign in to Google and approve.
3. Google then sends the browser to an address on `127.0.0.1`. If that page doesn't load, copy its address, paste it into the field the sheet shows and choose **Continue**. If it loads, the sign-in finishes on its own.

Antigravity keeps its own conversation for each chat. Visor sends no system prompt, no tool list and none of the earlier messages with a new one. If you edit an earlier message, the next message starts a fresh Antigravity conversation and sends it what you kept.

Visor's own tools reach it through [Visor's MCP server](/docs/using/agent-tools/#visor-as-an-mcp-server), the same one other harnesses use. Files, commands and code editing stay with Antigravity's tools.

When you sign in, Visor also adds its address to Antigravity's own MCP settings, so Google's Antigravity app and the `agy` command can use the tools too. Under **Connected**, the Antigravity card says "Visor's tools were added to Antigravity." It's one `visor` entry in `~/.gemini/config/mcp_config.json`. Visor leaves your other entries as they are, and removes only its own when you sign out. If the file can't be written, signing in still works and the card says what failed.

Antigravity runs in its **YOLO** mode, with no prompts for what it does with its own tools, and there's no setting for it. Visor never answers or approves a request for you. Whatever Antigravity still asks, including a question with fixed answers, shows in the chat in place of the message box, and the turn waits until you choose an answer or decline.

Visor keeps one Antigravity process running for each chat between your messages, so a new message doesn't wait for it to start. It closes after five idle minutes, when you stop a reply, remove the chat or sign out.

Antigravity answers wherever a model can be picked: in chats, workflows, crons and subagents. Each time, Visor sends it only the message that started the turn. Its own tools run outside the [sandbox](/docs/using/agent-tools/#sandbox), so a sandboxed conversation can't use an Antigravity model and says so. `/compact` asks Antigravity to compact its own conversation, and Visor's automatic compaction stays off for its chats. When Antigravity asks you something, the chat shows under Needs you and sends the usual notification, and the iPhone app shows the same question.

**Sign out** removes Pi's saved sign-in and Antigravity's own login, on a Mac the one in the Keychain. Antigravity's saved sessions go too.

### Claude through Claude Code

If you use Claude Code with a Claude plan, Visor runs Claude through Claude Code's own sign-in, on that plan. There's nothing to set up in Visor. When Claude Code is installed and signed in, **Claude Code** shows under **Connected**, and its `claude-code` models are in the list.

Until it is, setup shows **Use your Claude subscription**, with how:

1. Install Claude Code, if you haven't.
2. Sign in with your plan, in a terminal:

   ```sh
   claude auth login
   ```

3. Come back to Visor. Claude Code shows under **Connected**, with its models.

Claude Code keeps this sign-in, not Visor or Pi, so **Sign in** on the card can't do it for you. Sign out in Claude Code too. Visor ships its copy of the [`pi-claude-code`](https://github.com/earendil-works/pi-claude-code) provider. If you also installed that package with Pi, Visor uses its own copy.

### Claude Code or Anthropic

**Only Claude Code runs on your Claude plan. Anthropic bills at API prices.**

- **Claude Code** uses the sign-in Claude Code already has, and Visor's requests run through the `claude` command, on your plan. It needs Claude Code installed.
- **Anthropic** signs Visor in to your Claude account on its own, through a sign-in page, and bills what Visor runs at API prices. It doesn't need Claude Code. Pi saves this sign-in in `~/.pi/agent/auth.json`, so Pi in your terminal can use it too.

You can use both, and pick the model per chat.

### API keys

**Add key** on Fireworks, Vercel AI Gateway or OpenCode Go, or **Use an API key instead** in another provider's sheet, opens "Add your" provider "key", which asks for the key in a masked field. **Save key** saves it in Pi, and the provider moves up to **Connected**.

A key in your environment, like `ANTHROPIC_API_KEY` or `OPENROUTER_API_KEY`, also makes that provider's models available, without showing it as connected.

### Custom and local models

To add providers or models Pi doesn't list, including a local server that speaks the OpenAI API, put them in Pi's `~/.pi/agent/models.json`. Visor reads it and lists those models in Settings, Models. Setup doesn't offer them. **Custom model IDs** in Settings, Models takes a **Provider ID** and **Model ID** typed by hand.

### Sign out

Visor doesn't sign out of providers. Remove a sign-in with Pi in a terminal, or delete its entry from `~/.pi/agent/auth.json`.

## Choose a default model

Settings, Models sets what new tasks and chats start on.

- **Default model** is the model new chats, tasks, crons and the heartbeat use unless they name another. Until you choose one, and when Pi has no default either, they start on the first model with a working sign-in. For Claude Code that's its recommended model, **Default**.
- **Thinking** sets the default thinking level, from the levels the model supports.
- **Fast mode** asks for faster answers at about twice the usage, on models that have a fast tier, like OpenAI's GPT models through the API or a ChatGPT login.
- **Keep conversations cached for** is five minutes or one hour. One hour is the default. Replies within that window read history from the provider's cache. After it expires, a long conversation is slow to resume. Writing to the cache costs a little more with the hour.

### Favorites and models in the picker

![Settings, Models, Models in the picker: Find a model… above the providers, Anthropic on Only chosen with Claude Haiku 5.5 switched off, and Ollama on All models](../../../../assets/screenshots/settings-models-picker.webp)

Model pickers offer every model your signed-in providers have, grouped by provider. Star a model in any picker to make it a favorite. Favorites come first, under **Favorites**, and the **Favorites** toggle shows only them.

**Models in the picker**, in Settings, Models, narrows the list. Each provider offers **All models**, including ones it adds later, or **Only chosen**, with a switch for each model. With **Only chosen**, a model the provider adds later stays hidden until you turn it on. **Find a model…** finds one across providers. The model a chat or a default is using stays in its picker, tagged **hidden**. **Choose models** at the foot of a picker opens this section.

Visor keeps favorites and this choice in its own database. Until you change anything here, an `enabledModels` list in Pi's `~/.pi/agent/settings.json` sets what each provider starts with.

## Pick a model for one chat

The model chip in a conversation's status line picks the model for the next request. It doesn't change a request that's already running. Its picker has **Search models…**, a **Favorites** toggle and provider filters. A separate chip sets the **Thinking level**. A pick, or a star on a favorite, shows at once. If Visor refuses it, the earlier choice comes back and a toast says why, with **Try again**. You can also start a message with a model mention, like `@anthropic/claude-opus-5-5:high`, to switch before Visor reads it. See [mentions](/docs/using/conversations/#mention-instances-models-subagents-and-files).

## Unavailable models

A saved model can stop working in two ways:

- **It left the catalog.** Its provider is signed out, or no longer offers it. Visor says the provider "isn't signed in here, or no longer offers it".
- **The provider refused it.** The provider still lists it but turns runs down for your plan, subscription or permissions. Visor says the provider "refused it", with the reason: subscription, plan, no access or not offered.

Rate limits, quotas, timeouts, server errors and a rejected sign-in, like an expired login or a bad API key, don't mark a model. An expired login takes the provider's models out of the catalog until you sign in again. Then they come back at once.

Wherever you pick a model, an unavailable one shows **Unavailable** with the reason. Settings, Models says the model "is unavailable" and to pick another, since new chats can't start on it. A refused model offers **Try it again**, which clears the refusal so the next run tries it. Signing in to the provider again clears its refusals.

### In a chat

Chats never switch models on their own. The model chip says **Unavailable**, and Send reads **Pick another model to send**. Enter or Send then opens the picker instead of sending. A message that starts with a mention of another model still sends, because it switches first.

### In crons, the heartbeat and voice

Work that runs on its own falls back to your default model and says so in the chat, like "Ran on Claude Opus 5.5 because" the cron's model "is unavailable". A Needs you row asks you to **Pick another model**. If the default can't run either, the run stops with "Didn't run:" and the reason, and the row says the default model is unavailable too.

## Image generation

Settings, Image generation lets agents make images with your ChatGPT subscription's image quota when you ask. It's a separate sign-in from the OpenAI one for models, and it shows only in builds that include it. Sign in on its card. When you sign in to Visor on another machine, the browser ends up on a page that won't load. Paste that page's address into the field Visor shows.

## Usage

The **Usage** page (⌘9) shows each provider account's limits, the window closest to its limit first, and when each resets. At the top, **Limit to watch** shows the fullest of the limits the usage rings follow. Visor reads every signed-in provider again about every five minutes, whether or not the page is open. A reading it couldn't refresh stays in view, marked out of date. A sign-in that has expired for good says **Sign in again to read this account's usage** instead. Pi refreshes its own sign-ins as it would for a chat, and Visor refreshes Claude Code's credentials file before it expires.

Anthropic, through Pi's sign-in, and Claude Code, through Claude Code's own, are separate accounts with separate cards. Each card shows the account's plan windows when it has them, and its **Extra usage** while that's on: what you've spent this month against the monthly limit, in your account's currency. An account with extra usage is billed by it, so when a chat runs on that account its usage ring follows extra usage.

Antigravity shows its 5-hour and weekly limits for each group of models it reports. Google's server reads them without spending any. Visor reads them only after you sign in to Antigravity in Visor.

Visor reads the other providers through the [pi-usage](https://github.com/narumiruna/pi-extensions/tree/main/packages/pi-usage) extension, for any you're signed in to in Pi: Codex, OpenAI, GitHub Copilot, OpenRouter, Fireworks, Vercel AI Gateway, OpenCode Go and xAI. Each shows what its provider reports: windows as percentages, allowances with what's used and what's left, and balances or spend as amounts of their own. A balance is never shown as a share of a limit. The newer OpenAI sign-in reports no usage of its own; for ChatGPT plan usage, use the Codex sign-in.

### Copilot through an organization

When an organization pays for your Copilot seat, your own seat reports no limit: the organization's seats share one pool of included AI credits each month. To see that pool, open the menu on the GitHub Copilot row in Settings, Providers, and under **Usage from** pick the organization instead of **Personal**. The list shows the organizations that give you your Copilot seat.

GitHub lets only an organization's owners and billing managers read its billing, and Pi's Copilot sign-in can't read it at all, so Visor reads it with your GitHub CLI login. Each organization says **Uses your GitHub CLI login**, or that it needs an owner or billing manager's login. Without a GitHub CLI login, run `gh auth login` first.

The GitHub Copilot card then shows **Included credits**, how much of the pool the organization's seats have used this month. The pool resets at midnight UTC on the first of the month. **Additional usage** is what the organization has spent beyond the pool. GitHub doesn't report the pool's size, so Visor counts 1,900 credits for each Copilot Business seat and 3,900 for each Copilot Enterprise seat. For another plan it shows only what's used. `visor usage` and `visor --ai-usage-json` read the same pool.

A Claude subscription that limits Fable on its own shows Fable's weekly window beside the account's weekly one, and a Codex account with banked resets shows how many it has and when the next expires. Each appears only when the account has it.
