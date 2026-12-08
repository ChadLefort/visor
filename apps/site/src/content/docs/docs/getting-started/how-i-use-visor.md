---
title: How I use Visor
description: The parts of Visor I use every day, the parts I rarely touch, and what that says about how well tested each one is.
---

I built Visor for my own work, and [Why I built Visor](https://www.youtube.com/watch?v=Y-Fb-2DcvUE) tells that story in a couple of minutes. This page is the day-to-day version.

I don't use the most advanced parts of Visor much, and I'm not juggling dozens of agent conversations. On a normal day I have three or four small conversations going alongside two larger ones. That's the scale Visor gets most of its use at.

Some parts get used hard every day, and others mostly get used when I test them. The features I rarely use have tests, but they haven't had months of daily use behind them, so expect rougher edges there.

## Small tickets go through a workflow

Workflows were the first thing I built. I did the same eight steps every time I picked up a Jira ticket, so now Visor does them. For a small ticket, I start it and let its [workflow](/docs/getting-started/how-visor-works/) carry it through the stages. I step in when it needs me and merge the pull request myself.

## Bigger work happens in a project

When something needs a lot of back and forth, I skip the workflow and talk it through in a [project](/docs/using/projects-and-worktrees/) conversation. I go back and forth with the agent there until the work is right.

## Work without a ticket starts as a todo

Plenty of what I do has no Jira ticket. For that, I add a [todo](/docs/using/planning/) and [start it](/docs/using/planning/#start-a-todo) as an agent conversation when I'm ready.

## Needs you runs my day

After workflows, I wanted agents to link Jira tickets, pull requests and other conversations together. That turned into the feature I use most, and the one I least expected to: the [Needs you](/docs/using/sidebar-and-needs-you/) column. A teammate approving a pull request, QA passing a ticket and an agent waiting on an answer all land in one list. I work down that list all day.

## Integrations mostly feed Needs you

Jira, GitHub and [Beszel](/docs/connect/beszel/) are mainly there to put things in Needs you and to link tickets to the work. Two jobs I do in Visor itself. I do my code reviews on the [GitHub](/docs/using/github-and-jira/#github) page, and I manage pull requests and Jira tickets from the GitHub and [Jira](/docs/using/github-and-jira/#jira) pages. When Visor can't do something, I follow the link out to the real site and do it there.

## Other machines take the heavy runs

I run Visor on more than one machine and [link them](/docs/settings/instances/#link-instances). When my laptop is busy, I ask a conversation to [hand work to another instance](/docs/using/agent-tools/#chats-on-other-instances), like running the end-to-end tests there with the model and thinking level I pick. The results report back to the conversation I asked from.

## My phone gets as much use as my desk

I use Visor on my iPhone constantly, so the phone experience gets a lot of attention. That goes for the iPhone app and for Visor [added to the Home Screen](/docs/settings/instances/#share-on-this-network) as a web app.

[Voice](/docs/using/voice/) is the same split. I talk to Visor all the time in the iPhone app, but on my desktop I don't use voice in Visor at all. I dictate with Raycast instead.

## The wall frame is a second screen

I keep Visor on an Android [picture frame](/docs/frame/overview/) on my desk. I don't use it heavily, but it's a nice little second display.

## Councils for reviews

The most advanced feature I use regularly is [councils](/docs/using/councils/). I mostly run them for reviews. Two models review the same change, and a reviewer combines what they found into one report. I rarely use more than two.

## The browser, element picking and artifacts

While I work, I keep Visor's [browser](/docs/settings/desktop/#conversation-browser) open and pick elements on the page to show the agent exactly what I mean. I also ask agents for [artifacts](/docs/using/agent-tools/#artifacts) often.

## Bots and crons stay simple

My [bot](/docs/using/bot/) runs through [Discord](/docs/connect/discord/) and [Home Assistant](/docs/connect/home-assistant/), and that's it. My [crons](/docs/using/bot/#schedule-a-cron) handle small chores, like cleaning up old worktrees.

## What I rarely use

These exist because they're useful to have, but I seldom reach for them, so they've seen the least real use:

- **[Splitting work](/docs/using/orchestration/).** Fanning one task out to many runs isn't how I work.
- **[Sandboxed agents](/docs/using/agent-tools/#sandbox).** A good option to have. My own work rarely needs it.
- **[Dev containers](/docs/using/dev-containers/).** You can start a ticket in one. I run on the host.
- **[Google](/docs/connect/google/).** I don't use Google Workspace.
- **[Voice](/docs/using/voice/) on the desktop.** Raycast dictation covers it for me.
- **[The code editor](/docs/using/code-editing/), for writing code.** I rarely edit code by hand anymore. I do open files from links in a conversation to see what changed.

If you depend on one of these and something feels off, you've probably found an edge I haven't hit yet.
