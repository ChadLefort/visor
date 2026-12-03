import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

// A 1 px PNG, which the image shows at 16 px as a project's favicon.
const FAVICON = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (char) => char.charCodeAt(0),
);

for (const icon of ['auto', 'code'] as const) {
  test(`a project's new chat centres its ${icon === 'auto' ? 'favicon' : 'drawn icon'} on the path, with a gap`, async ({
    page,
    openFixture,
  }) => {
    await fakeBackend(page, (request) =>
      new URL(request.url).pathname === '/api/projects/icon'
        ? new Response(FAVICON, { headers: { 'content-type': 'image/png' } })
        : undefined,
    );
    await page.setViewportSize({ width: 1100, height: 900 });
    await openFixture(new URL('./NewChatSplash.fixture.tsx', import.meta.url), {
      search: `?icon=${icon}`,
    });

    const line = page.locator('.new-chat-project');
    const mark = line.locator(icon === 'auto' ? 'img' : 'svg');

    await expect(mark).toBeVisible();
    await expect(line).toContainText('/Users/chell/development/aperture/chamber-tests');

    const [markBox, pathBox] = await Promise.all([
      mark.boundingBox(),
      line.locator('.new-chat-project-path').boundingBox(),
    ]);

    if (!markBox || !pathBox) throw new Error('The icon or the path has no box.');

    expect(
      Math.abs(markBox.y + markBox.height / 2 - (pathBox.y + pathBox.height / 2)),
    ).toBeLessThan(1.5);
    expect(pathBox.x - (markBox.x + markBox.width)).toBeGreaterThanOrEqual(6);
  });
}
