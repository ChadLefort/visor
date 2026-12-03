import { visit } from '../demo.fixture';
import { OUTSIDE_CONTAINER, VISUAL } from './capture.fixture';
import { capturePart, expect, test } from './screen.fixture';

test.skip(!VISUAL, OUTSIDE_CONTAINER);

// Every section the demo offers in a browser, by its address and its heading. The Mac app's own
// (its window, Background and macOS permissions) need the app itself. Frame is left out: it follows
// Home Assistant over a live socket, which the demo has no stand-in for, so the run's isolation
// guard stops the demo when it reaches for its made-up host.
const SECTIONS = [
  ['account', 'Account'],
  ['appearance', 'Appearance'],
  ['keyboard', 'Keyboard'],
  ['editor', 'Editor'],
  ['notifications', 'Notifications'],
  ['calendars', 'Calendars'],
  ['sidebar', 'Sidebar'],
  ['models', 'Models'],
  ['instructions', 'Instructions and subagents'],
  ['memory', 'Memory'],
  ['image-generation', 'Image generation'],
  ['tools', 'Tools, skills and MCP'],
  ['workflow', 'Workflow'],
  ['stages', 'Workflow stages'],
  ['projects', 'Projects'],
  ['github', 'GitHub'],
  ['jira', 'Jira'],
  ['instances', 'Instances'],
  ['browser', 'Browser'],
  ['browser-extension', 'Browser extension'],
  ['devices', 'Simulators'],
  ['advanced', 'Advanced'],
] as const;

test.use({ viewport: { width: 1280, height: 1100 } });

for (const [section, title] of SECTIONS) {
  test(`Settings, ${title}`, async ({ page }) => {
    await visit(page, `/settings/${section}`);

    const panel = page.getByRole('main');

    await expect(panel.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
    await expect(panel.locator('[aria-busy="true"]')).toHaveCount(0);
    // oxlint-disable-next-line visor/comments
    // The section only: the list of sections beside it is the same on every one. The demo's HOME is
    // a new temporary directory each run, and its port is whichever the system gave it.
    await capturePart(panel, `one-dark-settings-${section}.png`, [
      panel.getByText(/visor-demo-/),
      panel.locator('input[value*="visor-demo-"]'),
      panel.getByLabel('Port', { exact: true }),
      panel.getByLabel('Browser address', { exact: true }),
    ]);
  });
}
