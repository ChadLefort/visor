/**
 * A Monday morning, UTC. The demo seeds its calendar, todos and reminders around it (`--now`), and
 * every page's clock is frozen there, so what's due and what's next read the same on every run. It's
 * years ahead because the server still runs on the real clock and refuses, say, a snooze that has
 * already ended. The bench runs its demo and pages from it too, on a clock that ticks (`--clock`).
 */
export const DEMO_NOW = '2036-03-03T09:30:00Z';
