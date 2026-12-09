---
title: How I use Visor
description: The parts of Visor I use every day, the parts I rarely touch, and what that says about how well tested each one is.
---

I built Visor for my own work, and [Why I built Visor](https://www.youtube.com/watch?v=Y-Fb-2DcvUE) tells that story in a couple of minutes. This page is the day-to-day version. I don't use the most advanced parts of Visor much, and I'm not juggling dozens of agent conversations. On a normal day I have three or four small conversations going alongside two larger ones, and that's the scale Visor gets most of its use at. Some parts get used hard every day, and others mostly get used when I test them. The ones I rarely touch have tests, but they haven't had months of daily use behind them, so expect rougher edges there.

Workflows were the first thing I built. I did the same eight steps every time I picked up a Jira ticket, so now Visor does them. When a small ticket comes in, I start it and let its [workflow](/docs/getting-started/how-visor-works/) carry it through the stages. I step in when it needs me and merge the pull request myself. Bigger work that needs a lot of back and forth skips the workflow. I talk it through in a [project](/docs/using/projects-and-worktrees/) conversation until the work is right. Plenty of what I do has no ticket at all, so it starts as a [todo](/docs/using/planning/) that I [start](/docs/using/planning/#start-a-todo) as a conversation when I'm ready.

After workflows, I wanted agents to link Jira tickets, pull requests and other conversations together. That turned into the feature I use most, and the one I least expected to, the [Needs you](/docs/using/sidebar-and-needs-you/) column. A teammate approving a pull request, QA passing a ticket and an agent waiting on an answer all land in one list, and I work down it all day. Most of my integrations exist to feed it. Jira, GitHub and [Beszel](/docs/connect/beszel/) mainly put things in Needs you and link tickets to the work. I still do two jobs in Visor itself. My code reviews happen on the [GitHub](/docs/using/github-and-jira/#github) page, and I manage pull requests and tickets from the GitHub and [Jira](/docs/using/github-and-jira/#jira) pages. When Visor can't do something, I follow the link out to the real site.

I run Visor on more than one machine and [link them](/docs/settings/instances/#link-instances). When my laptop is busy, I ask a conversation to [hand work to another instance](/docs/using/agent-tools/#chats-on-other-instances), like running the end-to-end tests there with the model and thinking level I pick. The results come back to the conversation I asked from.

My phone gets as much use as the desktop version. I use Visor on my iPhone constantly, both the app and the web app [added to the Home Screen](/docs/settings/instances/#share-on-this-network), so the phone experience gets a lot of attention. [Voice](/docs/using/voice/) follows the same split. I talk to Visor all the time in the iPhone app, but on my desktop I dictate with Raycast instead. I also keep Visor on an Android [picture frame](/docs/frame/overview/) on my desk. I don't use it heavily, but it's a nice little second display.

The most advanced feature I use regularly is [councils](/docs/using/councils/), mostly for reviews. Two models review the same change, and a reviewer combines what they found into one report. I rarely use more than two. While I work, I keep Visor's [browser](/docs/settings/desktop/#conversation-browser) open and pick elements on the page to show the agent exactly what I mean, and I ask agents for [artifacts](/docs/using/agent-tools/#artifacts) often. My [bot](/docs/using/bot/) runs through [Discord](/docs/connect/discord/) and [Home Assistant](/docs/connect/home-assistant/), and that's it. My [crons](/docs/using/bot/#schedule-a-cron) handle small chores, like cleaning up old worktrees.

## What I rarely use

These exist because they're useful to have, but I seldom reach for them, so they've seen the least real use:

- **[Splitting work](/docs/using/orchestration/).** Fanning one task out to many runs isn't how I work.
- **[Sandboxed agents](/docs/using/agent-tools/#sandbox).** A good option to have. My own work rarely needs it.
- **[Dev containers](/docs/using/dev-containers/).** You can start a ticket in one. I run on the host.
- **[Google](/docs/connect/google/).** I don't use Google Workspace.
- **[Voice](/docs/using/voice/) on the desktop.** Raycast dictation covers it for me.
- **[The code editor](/docs/using/code-editing/), for writing code.** I rarely edit code by hand anymore. I do open files from links in a conversation to see what changed.

If you depend on one of these and something feels off, you've probably found an edge I haven't hit yet.
