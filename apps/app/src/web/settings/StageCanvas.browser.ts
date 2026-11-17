import type { Locator, Page } from '@playwright/test';
import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { SettingsSnapshot } from '@visor/shared/settings';
import {
  DEFAULT_WORKFLOW,
  withSplitLane,
  type WorkflowConfig,
} from '@visor/shared/workflow-config';
import { moveTouches } from '@visor/testing/browser-touch.fixture';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { settingsFixture } from './fixtures.test-utils';
import { openSettings, settingsScreenshot } from './settings-layout.fixture';
import { LANE_GUTTER, LANE_GUTTER_MIN } from './stage-places';

// The canvas needs a real page: layout, pointer drags, focus and wheel scrolling.

type Backend = { saved: SettingsSnapshot['settings'][] };

// Opens Workflow stages at `width` × `height` on a backend that keeps what Save sends.
const openStages = async (
  page: Page,
  openFixture: OpenFixture,
  {
    width = 1440,
    height = 900,
    workflow = DEFAULT_WORKFLOW,
    theme = DEFAULT_APPEARANCE.theme,
    orchestrator = false,
  } = {},
): Promise<Backend> => {
  const backend: Backend = { saved: [] };
  let appearance = { ...DEFAULT_APPEARANCE, theme };

  let snapshot: SettingsSnapshot = {
    ...settingsFixture,
    settings: { ...settingsFixture.settings, workflow, ...(orchestrator ? { orchestrator } : {}) },
    restartRequired: false,
  };

  await page.setViewportSize({ width, height });
  await openSettings(
    page,
    openFixture,
    '/settings/stages',
    async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/appearance') {
        appearance = await request.json();

        return Response.json(appearance);
      }

      if (pathname === '/fixture-appearance') return Response.json(appearance);

      if (pathname === '/api/settings' && request.method === 'PUT') {
        const update: Pick<SettingsSnapshot, 'settings'> = await request.json();

        backend.saved.push(update.settings);
        snapshot = { ...snapshot, settings: update.settings, revision: snapshot.revision + 1 };
      }

      if (pathname === '/api/settings') return Response.json(snapshot);

      return undefined;
    },
    true,
  );

  return backend;
};

const canvas = (page: Page) => page.getByRole('region', { name: 'Pipeline' });

const node = (page: Page, id: string) => canvas(page).locator(`.react-flow__node[data-id="${id}"]`);

const circle = (page: Page, id: string) => node(page, id).locator('.stage-node-circle');

const formHeading = (page: Page) =>
  page.locator('[data-setting-id="stages.stage"]').getByRole('heading', { level: 2 });

// Nodes stay hidden until React Flow has measured them, so a reading waits until they show.
const center = async (locator: Locator) => {
  await expect(locator).toBeVisible();

  const box = await locator.boundingBox();

  if (!box) throw new Error('Not on screen.');

  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

// Draws a line from a handle onto a stage with the mouse, as the owner does.
const drawLine = async (page: Page, from: Locator, to: Locator) => {
  const [start, end] = await Promise.all([center(from), center(to)]);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + end.x) / 2, end.y, { steps: 4 });
  await page.mouse.move(end.x, end.y, { steps: 4 });

  return async () => page.mouse.up();
};

const order = (page: Page) =>
  canvas(page)
    .locator('.react-flow__node-stage')
    .evaluateAll((nodes) =>
      nodes
        .map((each) => ({
          id: each.getAttribute('data-id'),
          number: Number(each.querySelector('.stage-node-circle')?.textContent),
        }))
        .sort((a, b) => a.number - b.number)
        .map((each) => each.id),
    );

const insideCanvas = async (page: Page, id: string) => {
  const [frame, box] = await Promise.all([
    canvas(page).locator('.react-flow').boundingBox(),
    node(page, id).boundingBox(),
  ]);

  return Boolean(
    frame &&
    box &&
    box.x >= frame.x &&
    box.y >= frame.y &&
    box.x + box.width <= frame.x + frame.width &&
    box.y + box.height <= frame.y + frame.height,
  );
};

const viewport = (page: Page) => canvas(page).locator('.react-flow__viewport');

const transform = (page: Page) =>
  viewport(page).evaluate((element) => getComputedStyle(element).transform);

// The canvas's zoom, once it's been fitted: React Flow starts unfitted, at the identity.
const fittedZoom = async (page: Page) => {
  await expect.poll(() => transform(page)).not.toBe('matrix(1, 0, 0, 1, 0, 0)');

  return viewport(page).evaluate((element) => new DOMMatrix(getComputedStyle(element).transform).a);
};

// Nothing to save: the save bar shows only once the form has changed.
const clean = (page: Page) =>
  expect(page.getByRole('region', { name: 'Save workflow' })).toHaveCount(0);

// A token's value as the page's theme resolves it, for comparing with what an element shows.
const token = (page: Page, name: string, property: 'color' | 'backgroundColor' = 'color') =>
  page.evaluate(
    ([variable, key]) => {
      const probe = document.createElement('span');

      probe.style.setProperty(key === 'color' ? 'color' : 'background-color', `var(${variable})`);
      document.querySelector('.stage-canvas, .stage-list-rail')?.append(probe);

      const value = getComputedStyle(probe)[key];

      probe.remove();

      return value;
    },
    [name, property] as const,
  );

const extraStages = (count: number): WorkflowConfig => {
  const [implement] = DEFAULT_WORKFLOW.stages.filter((stage) => stage.id === 'implement');

  if (!implement) throw new Error('No implement stage.');

  const extra = Array.from({ length: count }, (_, index) => ({
    ...implement,
    id: `stage-extra${index}`,
    name: `Extra ${index + 1}`,
    returnsTo: [],
  }));

  return { ...DEFAULT_WORKFLOW, stages: [...DEFAULT_WORKFLOW.stages, ...extra] };
};

// How many points along a line fall on a stage's circle, name, tags or lane name, in any stage.
const crossings = (page: Page, id: string) =>
  canvas(page)
    .locator(`.react-flow__edge[data-id="${id}"] .react-flow__edge-path`)
    .evaluate((path) => {
      if (!(path instanceof SVGPathElement)) throw new Error('Not a path.');

      const matrix = path.getScreenCTM();

      if (!matrix) throw new Error('Not drawn.');

      const parts = [
        ...document.querySelectorAll(
          '.stage-node-circle, .stage-node-name, .stage-node-tags, .stage-node-lane',
        ),
      ].map((part) => part.getBoundingClientRect());

      const length = path.getTotalLength();

      return Array.from({ length: 200 }, (_, at) =>
        path.getPointAtLength((length * at) / 199).matrixTransform(matrix),
      ).filter((point) =>
        parts.some(
          (box) =>
            point.x > box.left && point.x < box.right && point.y > box.top && point.y < box.bottom,
        ),
      ).length;
    });

// A line's upright runs on screen, and whether any of them passes through a stage's box or its
// tags, which can be wider than the stage: a straight connector has one, a kinked one more.
const uprights = (page: Page, id: string) =>
  canvas(page)
    .locator(`.react-flow__edge[data-id="${id}"] .react-flow__edge-path`)
    .evaluate((path) => {
      if (!(path instanceof SVGPathElement)) throw new Error('Not a path.');

      const matrix = path.getScreenCTM();

      if (!matrix) throw new Error('Not drawn.');

      const length = path.getTotalLength();

      const points = Array.from({ length: 401 }, (_, at) =>
        path.getPointAtLength((length * at) / 400).matrixTransform(matrix),
      );

      // Runs of points going straight up or down, longer than a corner's curve.
      const runs: { x: number; top: number; bottom: number }[] = [];
      let start = 0;

      for (let at = 1; at <= points.length; at++) {
        const [from, to] = [points[start], points[at]];
        const upright = from && to && Math.abs(to.x - from.x) < 0.5;

        if (upright) continue;

        const end = points[at - 1];

        if (from && end && Math.abs(end.y - from.y) > 16)
          runs.push({ x: from.x, top: Math.min(from.y, end.y), bottom: Math.max(from.y, end.y) });

        start = at;
      }

      const boxes = [...document.querySelectorAll('.react-flow__node, .stage-node-tags')].map(
        (box) => box.getBoundingClientRect(),
      );

      return {
        count: runs.length,
        through: runs.some((run) =>
          boxes.some(
            (box) =>
              run.x > box.left && run.x < box.right && run.top < box.bottom && run.bottom > box.top,
          ),
        ),
      };
    });

// Whether any two stages' boxes, or a stage's and Add stage's, overlap on the canvas.
const overlapping = (page: Page) =>
  canvas(page)
    .locator('.react-flow__node')
    .evaluateAll((nodes) => {
      const boxes = nodes.map((each) => each.getBoundingClientRect());

      return boxes.some((box, at) =>
        boxes
          .slice(at + 1)
          .some(
            (other) =>
              box.left < other.right &&
              other.left < box.right &&
              box.top < other.bottom &&
              other.top < box.bottom,
          ),
      );
    });

// The default's stages with the split lane, keeping only the `here` stages named, so the lane is
// longer or shorter than the stages it stands in for, or without the lane's stages named.
const forkedWorkflow = (
  here: readonly string[],
  dropped: readonly string[] = [],
): WorkflowConfig => ({
  ...DEFAULT_WORKFLOW,
  stages: withSplitLane(DEFAULT_WORKFLOW.stages)
    .filter(
      (stage) =>
        !['branch', 'reproduce', 'implement'].includes(stage.id) || here.includes(stage.id),
    )
    .filter((stage) => !dropped.includes(stage.id))
    .map((stage) => ({
      ...stage,
      returnsTo: stage.returnsTo.filter(
        (id) => here.includes(id) || !['branch', 'reproduce', 'implement', ...dropped].includes(id),
      ),
    })),
});

const returnsOf = (workflow: WorkflowConfig | undefined, id: string) =>
  workflow?.stages.find((stage) => stage.id === id)?.returnsTo;

// 1100 leaves the canvas about 700px, just over the six stages a row needs.
for (const [width, height] of [
  [1440, 900],
  [1100, 900],
]) {
  test(`at ${width}px the default pipeline draws eight circles in order with their tags and lines`, async ({
    page,
    openFixture,
  }) => {
    await openStages(page, openFixture, { width, height });
    await expect(node(page, 'babysit')).toBeVisible();
    expect(await fittedZoom(page)).toBe(1);
    await settingsScreenshot(page, `canvas-${width}`);
    await clean(page);

    expect(await order(page)).toEqual(DEFAULT_WORKFLOW.stages.map((stage) => stage.id));
    await expect(node(page, 'reproduce').locator('.stage-node-tag')).toHaveText([
      'Can skip',
      'Worktree',
    ]);
    await expect(node(page, 'publish').locator('.stage-node-tag')).toHaveText(['Needs PR', 'Jira']);
    await expect(canvas(page).locator('.stage-line-next')).toHaveCount(7);
    await expect(canvas(page).locator('.stage-line-skip')).toHaveCount(1);
    // Research is picked first, and it has nowhere to go back to.
    await expect(canvas(page).locator('.stage-line-back')).toHaveCount(0);

    // Every stage is fitted in the canvas, and the list waits for a phone.
    for (const id of [...DEFAULT_WORKFLOW.stages.map((stage) => stage.id), ':add'])
      expect(await insideCanvas(page, id)).toBe(true);

    await expect(page.locator('.stage-list-item')).toHaveCount(0);
  });
}

const frameWidth = (page: Page) =>
  page.locator('.stage-canvas-frame').evaluate((element) => element.getBoundingClientRect().width);

const listItem = (page: Page, name: string) =>
  page.locator('.stage-list-item').filter({ has: page.getByText(name, { exact: true }) });

test('at 820px beside the Settings sidebar the stages are the rail, with the form inline', async ({
  page,
  openFixture,
}) => {
  await openStages(page, openFixture, { width: 820, height: 1180 });
  await expect(page.locator('.stage-list-item')).toHaveCount(8);
  await settingsScreenshot(page, 'canvas-820');
  expect(await frameWidth(page)).toBeLessThan(672);
  await expect(page.locator('.react-flow')).toHaveCount(0);
  await expect(page.getByText(/Drag from a stage/)).toHaveCount(0);

  await listItem(page, 'Review').click();
  await expect(formHeading(page)).toHaveText('Review');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the canvas comes and goes with room for it, keeping the picked stage and edits', async ({
  page,
  openFixture,
}) => {
  await openStages(page, openFixture, { width: 1024, height: 900 });
  await expect(page.locator('.stage-list-item')).toHaveCount(8);
  await expect(page.locator('.react-flow')).toHaveCount(0);

  await listItem(page, 'Review').click();

  const name = page
    .locator('[data-setting-id="stages.stage"]')
    .getByRole('textbox', { name: 'Name' });

  await name.fill('Look again');

  // Collapsing the sidebar gives the canvas room, with the same stage picked and the edit kept.
  await page
    .locator('.settings-heading')
    .getByRole('button', { name: /collapse/i })
    .click();
  await expect(node(page, 'review')).toHaveAttribute('aria-current', 'true');
  expect(await frameWidth(page)).toBeGreaterThanOrEqual(672);
  await expect(node(page, 'review').locator('.stage-node-name')).toHaveText('Look again');
  await expect(name).toHaveValue('Look again');

  // Opening it again takes the room back, and the list shows with the same stage picked.
  await page.locator('.settings-nav .sidebar-toggle').click();
  await expect(page.locator('.react-flow')).toHaveCount(0);
  await expect(listItem(page, 'Look again')).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('region', { name: 'Save workflow' }).getByRole('status')).toHaveText(
    'Unsaved changes',
  );
});

test('picking a stage shows its form and its arcs back', async ({ page, openFixture }) => {
  await openStages(page, openFixture);
  await node(page, 'review').click();

  await expect(formHeading(page)).toHaveText('Review');
  await expect(node(page, 'review')).toHaveAttribute('aria-current', 'true');
  await expect(canvas(page).locator('.stage-line-back')).toHaveCount(2);
  await expect(
    canvas(page).getByRole('group', { name: 'Review can go back to Validate' }),
  ).toBeVisible();
  await settingsScreenshot(page, 'canvas-picked');
  await clean(page);
  await canvas(page).getByRole('button', { name: 'Fit to view' }).click();
  await clean(page);

  // Each stage tells a screen reader how to pick it and move it.
  const described = await node(page, 'review').getAttribute('aria-describedby');

  await expect(page.locator(`[id="${described}"]`)).toHaveText(
    'Press Enter to pick this stage. Once it is picked, the arrow keys move it.',
  );

  // Enter picks the focused stage too.
  await node(page, 'babysit').focus();
  await page.keyboard.press('Enter');
  await expect(formHeading(page)).toHaveText('Babysit');
  await expect(canvas(page).locator('.stage-line-back')).toHaveCount(4);
});

test('a line from the next handle reorders, and one from the back handle adds a way back', async ({
  page,
  openFixture,
}) => {
  const backend = await openStages(page, openFixture);

  // Review becomes implement's next stage.
  await node(page, 'implement').click();

  const release = await drawLine(
    page,
    node(page, 'implement').locator('.stage-node-next'),
    circle(page, 'review'),
  );

  await expect(node(page, 'review').locator('.stage-node')).toHaveAttribute(
    'data-landing',
    'allowed',
  );
  await release();
  await expect
    .poll(() => order(page))
    .toEqual([
      'research',
      'branch',
      'reproduce',
      'implement',
      'review',
      'validate',
      'publish',
      'babysit',
    ]);
  await expect(page.getByRole('region', { name: 'Save workflow' }).getByRole('status')).toHaveText(
    'Unsaved changes',
  );

  // A read-only stage is refused while drawing, and letting go there changes nothing.
  await node(page, 'babysit').click();

  const refused = await drawLine(
    page,
    node(page, 'babysit').locator('.stage-node-back'),
    circle(page, 'branch'),
  );

  await expect(node(page, 'branch').locator('.stage-node')).toHaveAttribute(
    'data-landing',
    'refused',
  );
  await refused();
  await expect(formHeading(page)).toHaveText('Babysit');
  await expect(canvas(page).locator('.stage-line-back')).toHaveCount(4);

  // Reproduce can change files, so it's somewhere babysit can go back to.
  const added = await drawLine(
    page,
    node(page, 'babysit').locator('.stage-node-back'),
    circle(page, 'reproduce'),
  );

  await added();
  await expect(canvas(page).locator('.stage-line-back')).toHaveCount(5);
  await expect(
    page
      .locator('[data-setting-id="stages.returns"]')
      .getByRole('button', { name: 'Reproduce', pressed: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Save workflow' }).click();
  await expect.poll(() => backend.saved.length).toBe(1);
  expect(backend.saved[0]?.workflow.stages.map((stage) => stage.id).slice(3, 6)).toEqual([
    'implement',
    'review',
    'validate',
  ]);
  expect(returnsOf(backend.saved[0]?.workflow, 'babysit')).toEqual([
    'reproduce',
    'implement',
    'review',
    'validate',
    'publish',
  ]);
});

test('Delete removes a focused way back, and the main line stays', async ({
  page,
  openFixture,
}) => {
  await openStages(page, openFixture);
  await node(page, 'review').click();

  const way = canvas(page).getByRole('group', { name: 'Review can go back to Validate' });

  // Tab reaches the picked stage's ways back straight after it, then the stage after.
  await node(page, 'review').focus();
  await page.keyboard.press('Tab');
  await expect(
    canvas(page).getByRole('group', { name: 'Review can go back to Implement' }),
  ).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(way).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(node(page, 'publish')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(way).toBeFocused();
  // Its focus band is the focus color at full strength, for contrast on light themes too.
  await expect(way.locator('.react-flow__edge-interaction')).toHaveCSS('stroke-opacity', '1');
  await page.keyboard.press('Delete');
  await expect(way).toHaveCount(0);
  await expect(canvas(page).locator('.stage-line-back')).toHaveCount(1);
  await expect(node(page, 'review')).toBeFocused();
  await expect(
    page
      .locator('[data-setting-id="stages.returns"]')
      .getByRole('button', { name: 'Validate', pressed: false }),
  ).toBeVisible();

  // Backspace on a stage deletes nothing.
  await page.keyboard.press('Backspace');
  await expect(canvas(page).locator('.stage-line-next')).toHaveCount(7);
  await expect(node(page, 'review')).toHaveCount(1);
});

test('a moved stage keeps its place once saved, and Tidy up puts it back', async ({
  page,
  openFixture,
}) => {
  const backend = await openStages(page, openFixture);

  await expect(circle(page, 'validate')).toBeVisible();

  const start = await center(circle(page, 'validate'));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y + 60, { steps: 4 });
  await page.mouse.move(start.x + 80, start.y + 120, { steps: 4 });
  await settingsScreenshot(page, 'canvas-dragging');
  await page.mouse.up();

  await expect(formHeading(page)).toHaveText('Validate');
  await page.getByRole('button', { name: 'Save workflow' }).click();
  await expect.poll(() => backend.saved.length).toBe(1);

  const saved = backend.saved[0]?.workflow.stages ?? [];
  const validate = saved.find((stage) => stage.id === 'validate')?.position;
  const review = saved.find((stage) => stage.id === 'review')?.position;

  // Every stage keeps the place it's drawn at, the moved one lower than the rest.
  expect(saved.every((stage) => stage.position)).toBe(true);
  expect((validate?.y ?? 0) - (review?.y ?? 0)).toBeGreaterThan(60);

  await page.reload();

  const [moved, beside] = await Promise.all([
    center(circle(page, 'validate')),
    center(circle(page, 'review')),
  ]);

  expect(moved.y - beside.y).toBeGreaterThan(40);

  await canvas(page).getByRole('button', { name: 'Tidy up' }).click();
  await expect
    .poll(
      async () =>
        (await center(circle(page, 'validate'))).y - (await center(circle(page, 'review'))).y,
    )
    .toBe(0);
  await expect(canvas(page).getByRole('button', { name: 'Tidy up' })).toBeDisabled();
  await page.getByRole('button', { name: 'Save workflow' }).click();
  await expect.poll(() => backend.saved.length).toBe(2);
  expect(backend.saved[1]?.workflow.stages.some((stage) => stage.position)).toBe(false);
});

test('the wheel over the canvas scrolls the page, and never zooms it', async ({
  page,
  openFixture,
}) => {
  await openStages(page, openFixture, { width: 1440, height: 700 });
  await fittedZoom(page);

  const scroller = page.locator('.settings-main');

  const [before, zoom, spot] = await Promise.all([
    scroller.evaluate((element) => element.scrollTop),
    transform(page),
    center(circle(page, 'implement')),
  ]);

  await page.mouse.move(spot.x, spot.y - 60);
  await page.mouse.wheel(0, 300);
  await expect
    .poll(() => scroller.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(before);
  expect(await transform(page)).toBe(zoom);
});

test('Escape on a stage neither picks it nor lets go of the picked one', async ({
  page,
  openFixture,
}) => {
  await openStages(page, openFixture);
  await expect(node(page, 'branch')).toBeVisible();

  await node(page, 'branch').focus();
  await page.keyboard.press('Escape');
  await expect(formHeading(page)).toHaveText('Research');
  await expect(node(page, 'branch')).toBeFocused();

  // The picked stage keeps focus, and the arrow keys still move it.
  const before = await center(circle(page, 'research'));

  await node(page, 'research').focus();
  await page.keyboard.press('Escape');
  await expect(node(page, 'research')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(async () => (await center(circle(page, 'research'))).x)
    .toBeGreaterThan(before.x);
});

test('Add stage on the canvas takes a click', async ({ page, openFixture }) => {
  await openStages(page, openFixture);
  await canvas(page).getByRole('button', { name: 'Add stage' }).click();
  await expect(canvas(page).locator('.react-flow__node-stage')).toHaveCount(9);
  await expect(formHeading(page)).toHaveText('New stage');
});

test('a long pipeline grows the canvas rather than shrinking its text', async ({
  page,
  openFixture,
}) => {
  await openStages(page, openFixture, { width: 1100, workflow: extraStages(16) });
  await expect(node(page, 'stage-extra15')).toBeVisible();
  expect(await fittedZoom(page)).toBe(1);
  expect(await insideCanvas(page, ':add')).toBe(true);
});

test.describe('on a touch screen', () => {
  // A tablet's touch screen: Chrome scrolls by touch only with mobile emulation on.
  test.use({ hasTouch: true, isMobile: true });

  test('a swipe over the canvas scrolls the page, and leaves the stages where they are', async ({
    page,
    openFixture,
  }) => {
    // Tall enough that the canvas, under the row of workflows, sits clear of the bottom edge.
    await openStages(page, openFixture, { width: 1440, height: 800 });
    await fittedZoom(page);

    const scroller = page.locator('.settings-main');
    const spot = await center(circle(page, 'implement'));

    // Over the background, then starting on a stage.
    for (const from of [{ x: spot.x + 52, y: spot.y - 90 }, spot]) {
      const before = await scroller.evaluate((element) => element.scrollTop);

      await moveTouches(page, [{ from, to: { x: from.x, y: from.y - 200 } }]);
      await expect
        .poll(() => scroller.evaluate((element) => element.scrollTop))
        .toBeGreaterThan(before);
      await scroller.evaluate((element) => element.scrollTo({ top: 0 }));
    }

    await clean(page);
    await expect(formHeading(page)).toHaveText('Research');
  });
});

test('Tab reaches the stages with a ring drawn inside, and Vim moves through them', async ({
  page,
  openFixture,
}) => {
  await openStages(page, openFixture);

  await canvas(page).getByRole('button', { name: 'Fit to view' }).focus();
  await page.keyboard.press('Tab');
  await expect(node(page, 'research')).toBeFocused();
  expect(
    await node(page, 'research').evaluate((element) => {
      const style = getComputedStyle(element);

      return [style.outlineStyle, style.outlineOffset];
    }),
  ).toEqual(['solid', '-2px']);
  await page.keyboard.press('Tab');
  await expect(node(page, 'branch')).toBeFocused();

  // With Vim on, j and k step through the stages as rows of the page, Enter picks one, and the
  // arrow keys stay React Flow's, moving the picked stage.
  await page.evaluate('setVimMode(true)');
  await page.keyboard.press('j');
  await expect(node(page, 'reproduce')).toBeFocused();
  await page.keyboard.press('k');
  await expect(node(page, 'branch')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(formHeading(page)).toHaveText('Branch');

  const before = await center(circle(page, 'branch'));

  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await center(circle(page, 'branch'))).y).toBeGreaterThan(before.y);
  await expect(page.getByRole('region', { name: 'Save workflow' }).getByRole('status')).toHaveText(
    'Unsaved changes',
  );

  // Ctrl+H leaves the page for the sections, and Ctrl+L comes back to the stage.
  await page.keyboard.press('Control+h');
  await expect(page.locator('.settings-page-body :focus')).toHaveCount(0);
  await page.keyboard.press('Control+l');
  await expect(node(page, 'branch')).toBeFocused();
});

test('the canvas follows a light theme', async ({ page, openFixture }) => {
  await openStages(page, openFixture, { theme: 'github-light' });
  await node(page, 'review').click();

  // The circles, rings and lines are the theme's own tokens.
  await expect(circle(page, 'review')).toHaveCSS(
    'background-color',
    await token(page, '--bg', 'backgroundColor'),
  );
  await expect(circle(page, 'review')).toHaveCSS('border-top-color', await token(page, '--accent'));
  await expect(circle(page, 'research')).toHaveCSS('border-top-color', await token(page, '--dim'));
  await expect(canvas(page).locator('.stage-line-back .react-flow__edge-path').first()).toHaveCSS(
    'stroke',
    await token(page, '--accent'),
  );
  await settingsScreenshot(page, 'canvas-light');
});

for (const [width, height, name] of [
  [820, 1180, 'rail-820-light'],
  [390, 844, 'rail-phone-light'],
] as const) {
  test(`at ${width}px the rail follows a light theme`, async ({ page, openFixture }) => {
    await openStages(page, openFixture, { width, height, theme: 'github-light' });
    await expect(page.locator('.stage-list-item')).toHaveCount(8);
    await expect(page.locator('.stage-list-number').first()).toHaveCSS(
      'background-color',
      await token(page, '--bg', 'backgroundColor'),
    );
    await expect(page.locator('.stage-list-number').first()).toHaveCSS(
      'border-top-color',
      await token(page, '--accent'),
    );
    await settingsScreenshot(page, name);
  });
}

test('eleven stages wrap onto a second row and stay in view', async ({ page, openFixture }) => {
  const workflow = extraStages(3);

  await openStages(page, openFixture, { workflow });
  await expect(node(page, 'stage-extra2')).toBeVisible();
  await node(page, 'babysit').click();
  await settingsScreenshot(page, 'canvas-eleven');
  await clean(page);

  const [first, last] = await Promise.all([
    center(circle(page, 'research')),
    center(circle(page, 'stage-extra2')),
  ]);

  expect(last.y).toBeGreaterThan(first.y);

  for (const id of ['research', 'stage-extra2', ':add'])
    expect(await insideCanvas(page, id)).toBe(true);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the stages are a rail with no canvas, and a stage opens in its sheet', async ({
    page,
    openFixture,
  }) => {
    await openStages(page, openFixture, { width: 390, height: 844 });
    await expect(page.locator('.stage-list-item')).toHaveCount(8);
    await expect(page.locator('.react-flow')).toHaveCount(0);
    await expect(
      page
        .locator('.stage-list-item')
        .filter({ has: page.getByText('Review', { exact: true }) })
        .locator('.stage-list-back'),
    ).toHaveText('Can go back to Implement, Validate');
    await settingsScreenshot(page, 'rail-phone');

    await page
      .locator('.stage-list-item')
      .filter({ has: page.getByText('Validate', { exact: true }) })
      .click();
    await expect(page.getByRole('dialog', { name: 'Validate' })).toBeVisible();
  });
});

test('with Orchestrator on, the rail forks after the first stage and rejoins at Validate', async ({
  page,
  openFixture,
}) => {
  const backend = await openStages(page, openFixture, { orchestrator: true });

  await expect(canvas(page).locator('.stage-line-next')).toHaveCount(11);

  const [research, branch, split, combine, validate] = await Promise.all(
    ['research', 'branch', 'split', 'combine', 'validate'].map((id) => center(circle(page, id))),
  );

  // The lanes start a step after Research, the split lane below the stages it stands in for, and
  // both come back to Validate's row.
  expect(Math.round(branch.x)).toBe(Math.round(split.x));
  expect(split.y - branch.y).toBeGreaterThan(120);
  expect(Math.round(validate.y)).toBe(Math.round(research.y));
  expect(validate.x).toBeGreaterThan(combine.x);
  await expect(node(page, 'branch').locator('.stage-node-lane')).toHaveText('Do it here');
  await expect(node(page, 'split').locator('.stage-node-lane')).toHaveText('Split it');
  await expect(node(page, 'split').locator('.stage-node-circle')).toHaveText('2');
  await expect(node(page, 'validate').locator('.stage-node-circle')).toHaveText('5');
  await expect(node(page, 'run')).toHaveAccessibleName(/^3\. Run, Split it, Starts runs/);

  // Every stage and the lane names fit in the canvas, clear of each other.
  for (const id of ['research', 'implement', 'split', 'combine', 'babysit', ':add'])
    expect(await insideCanvas(page, id)).toBe(true);

  // Do it here keeps one step from Research to Babysit, with Add stage the next step on.
  const top = await Promise.all(
    [
      'research',
      'branch',
      'reproduce',
      'implement',
      'validate',
      'review',
      'publish',
      'babysit',
      ':add',
    ].map((id) => center(circle(page, id))),
  );

  const steps = top.slice(1).map((each, at) => Math.round(each.x - (top[at]?.x ?? 0)));
  const [gutter = 0] = steps;

  // One row at a 1440px window, with one step between stages and a gutter, the same both times,
  // before the lanes and again before Validate, wide enough for the widest tags either side.
  expect(steps).toEqual([gutter, 104, 104, gutter, 104, 104, 104, 104]);
  expect(gutter).toBeGreaterThanOrEqual(104 + LANE_GUTTER_MIN);
  expect(new Set(top.map((each) => Math.round(each.y)))).toEqual(new Set([Math.round(research.y)]));
  // The lane's line rises into Validate clear of every name, as does the line down into it.
  expect(await crossings(page, 'next:combine:validate')).toBe(0);
  expect(await crossings(page, 'next:research:split')).toBe(0);

  // Down into the lane and back up are each one straight upright through clear space, and the top
  // row's own lines either side of the lanes are flat.
  for (const id of ['next:research:split', 'next:combine:validate'])
    expect({ id, ...(await uprights(page, id)) }).toEqual({ id, count: 1, through: false });

  for (const id of ['next:research:branch', 'next:implement:validate'])
    expect({ id, ...(await uprights(page, id)) }).toEqual({ id, count: 0, through: false });

  const [branchName, splitLabel] = await Promise.all([
    node(page, 'branch').locator('.stage-node-tags, .stage-node-name').last().boundingBox(),
    node(page, 'split').locator('.stage-node-lane').boundingBox(),
  ]);

  const branchBottom = (branchName?.y ?? 0) + (branchName?.height ?? 0);

  expect((splitLabel?.y ?? 0) - branchBottom).toBeGreaterThan(0);

  // Validate goes back to Run and Combine, down in the split lane.
  await node(page, 'validate').click();
  await expect(
    canvas(page).getByRole('group', { name: 'Validate can go back to Run' }),
  ).toBeVisible();
  await settingsScreenshot(page, 'canvas-fork');

  // Dragging a split lane stage moves it, not out of the lane, and Tidy up puts it back.
  const start = await center(circle(page, 'run'));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y - 120, { steps: 4 });
  await page.mouse.move(start.x + 80, start.y - 160, { steps: 4 });
  await page.mouse.up();
  await expect(formHeading(page)).toHaveText('Run');
  await expect(node(page, 'run').locator('.stage-node-circle')).toHaveText('3');
  await page.getByRole('button', { name: 'Save workflow' }).click();
  await expect.poll(() => backend.saved.length).toBe(1);

  const saved = backend.saved[0]?.workflow.stages ?? [];

  expect(saved.filter((stage) => stage.lane).map((stage) => stage.id)).toEqual([
    'split',
    'run',
    'combine',
  ]);

  await canvas(page).getByRole('button', { name: 'Tidy up' }).click();
  await expect
    .poll(async () => {
      const [run, reproduce] = await Promise.all([
        center(circle(page, 'run')),
        center(circle(page, 'reproduce')),
      ]);

      return Math.round(run.y - reproduce.y);
    })
    .toBeGreaterThan(120);
});

test('with Orchestrator on, a next line can’t take a stage into the split lane', async ({
  page,
  openFixture,
}) => {
  await openStages(page, openFixture, { orchestrator: true });
  await node(page, 'split').click();
  await expect(formHeading(page)).toHaveText('Split');

  const release = await drawLine(
    page,
    node(page, 'split').locator('.stage-node-next'),
    circle(page, 'review'),
  );

  await expect(node(page, 'review').locator('.stage-node')).toHaveAttribute(
    'data-landing',
    'refused',
  );
  await release();
  // Nothing moved: Review is still the stage after Validate, and the lane as it was.
  await expect(circle(page, 'review')).toHaveText('6');
  await expect(circle(page, 'split')).toHaveText('2');
  await expect(page.getByRole('region', { name: 'Save workflow' })).toHaveCount(0);
});

for (const [lane, here, dropped] of [
  ['longer than', ['branch'], []],
  ['shorter than', ['branch', 'reproduce', 'implement'], ['combine']],
  ['as long as', ['branch', 'reproduce', 'implement'], []],
] as const)
  test(`with Orchestrator on, a split lane ${lane} the stages it stands in for stays under them, its lines clear at 1214px`, async ({
    page,
    openFixture,
  }) => {
    const workflow = forkedWorkflow(here, dropped);
    const ids = workflow.stages.map((stage) => stage.id);
    const laneIds = workflow.stages.filter((stage) => stage.lane).map((stage) => stage.id);
    const last = laneIds.at(-1) ?? '';

    await openStages(page, openFixture, { width: 1214, height: 756, workflow, orchestrator: true });
    await expect(canvas(page).locator('.react-flow__node-stage')).toHaveCount(ids.length);

    const places = await Promise.all(ids.map((id) => center(circle(page, id))));
    const at = (id: string) => places[ids.indexOf(id)] ?? { x: NaN, y: NaN };
    const lastHere = at(here.at(-1) ?? '');

    // The lane hangs below Do it here from Branch's column on, and Validate is the next step
    // after whichever way through ends later, on Research's row.
    const ends = Math.max(lastHere.x, at(last).x);

    for (const id of laneIds) {
      expect(at(id).y).toBeGreaterThan(at('research').y + 120);
      expect(Math.round(at(id).x)).toBeGreaterThanOrEqual(Math.round(at('branch').x));
      expect(at(id).x).toBeLessThan(at('validate').x);
    }

    expect(Math.round(at('validate').x - ends)).toBe(104 + LANE_GUTTER);
    expect(Math.round(at('validate').y)).toBe(Math.round(at('research').y));
    expect(await overlapping(page)).toBe(false);

    // No main line, the one back from the lane or one onto the next row, crosses a stage's name.
    const lines = await canvas(page)
      .locator('.react-flow__edge.stage-line-next')
      .evaluateAll((edges) => edges.map((edge) => edge.getAttribute('data-id') ?? ''));

    expect(lines).toContain(`next:${last}:validate`);

    for (const id of ['next:research:split', `next:${last}:validate`])
      expect({ id, ...(await uprights(page, id)) }).toEqual({ id, count: 1, through: false });

    for (const id of lines)
      expect({ id, crossings: await crossings(page, id) }).toEqual({ id, crossings: 0 });

    for (const id of [...ids, ':add']) expect(await insideCanvas(page, id)).toBe(true);
  });

test('with Orchestrator on, a lane under stages placed by hand lines up under them and rejoins straight', async ({
  page,
  openFixture,
}) => {
  let column = 0;

  // Placed with Orchestrator off, a step apart: the lane wasn't there to make room for.
  const workflow: WorkflowConfig = {
    ...DEFAULT_WORKFLOW,
    stages: withSplitLane(DEFAULT_WORKFLOW.stages).map((stage) =>
      stage.lane ? stage : { ...stage, position: { x: 104 * column++, y: 0 } },
    ),
  };

  await openStages(page, openFixture, { workflow, orchestrator: true });

  const [branch, split, implement, combine] = await Promise.all(
    ['branch', 'split', 'implement', 'combine'].map((id) => center(circle(page, id))),
  );

  expect(Math.round(split.x)).toBe(Math.round(branch.x));
  expect(Math.round(combine.x)).toBe(Math.round(implement.x));

  for (const id of ['next:research:split', 'next:combine:validate'])
    expect({ id, ...(await uprights(page, id)) }).toEqual({ id, count: 1, through: false });
});
