# Improvements and feature cleanup

Open items only. Remove finished work; Git history tracks it.

## Later features

Agree on scope before starting.

### Proactive agents

Extends crons and conversations under the existing pause switch and daily spend cap:

- Per-cron memory persisted across chats.
- Opt-in "Let an agent handle it" flag on todos and events, with a default setting. Unopted items never trigger agents.
- A triage cron starts a conversation per opted-in todo, reporting to Needs you and requiring owner approval to finish unless "Finish it if you can" is enabled.
- Events prepare ahead through their linked agent.

Todos never self-start; that violates the [product contract](north-star.md).

### Update all instances

- Trigger a coordinated update across linked Visor instances (Settings → Instances / Linked machines) so peers can pull/install the latest release or build, drain running work, restart cleanly, and report version and sharing health back to the initiating instance instead of updating each machine manually.
