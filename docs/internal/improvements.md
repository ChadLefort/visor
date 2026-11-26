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

### Voice and wake word (Google Colab)

- **Stronger `Hey Visor` wake word.** Move `apps/home-assistant/wakeword/` training to a repeatable Google Colab GPU notebook with broader synthetic voices, pause variants (`"Hey, Visor"`), and hard negatives (`"Hey Ivan"`, `"advisor"`, `"hey diver"`) to close the unseen-recall gap against Nabu Casa's stock models; consider reusing the `.tflite` model on the Android wall frame for hands-free wake.
- **Custom Visor voice.** Train a lightweight Piper/Kokoro voice on Colab (a calm, dry, slightly deadpan character somewhere between HAL 9000 and a male-leaning GLaDOS) and host it on the homelab as an optional voice endpoint so the desktop and iOS installs stay small.

### Update all instances

- Trigger a coordinated update across linked Visor instances (Settings → Instances / Linked machines) so peers can pull/install the latest release or build, drain running work, restart cleanly, and report version and sharing health back to the initiating instance instead of updating each machine manually.
