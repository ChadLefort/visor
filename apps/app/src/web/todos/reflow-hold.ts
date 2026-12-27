import { releaseStarts, settle, subscribeSettling } from './start-hold';

const rowsDrawn = (page: HTMLElement) => {
  const top = page.getBoundingClientRect().top - page.scrollTop;

  return [...page.querySelectorAll<HTMLElement>('.todo-row')]
    .map((row) => `${row.dataset.todo ?? ''}@${Math.round(row.getBoundingClientRect().top - top)}`)
    .join(' ');
};

export const watchReflow = (page: HTMLElement | null) => {
  if (!page) return;

  let last = rowsDrawn(page);
  let frame: number | undefined;

  const sizes = new ResizeObserver(() => schedule());

  const watchChildren = () => {
    for (const child of page.children) sizes.observe(child);
  };

  const check = () => {
    frame = undefined;
    watchChildren();

    const next = rowsDrawn(page);

    if (next === last) return;

    last = next;
    settle();
  };

  const schedule = () => {
    frame ??= requestAnimationFrame(check);
  };

  const unwatchSettling = subscribeSettling((settling) => {
    if (settling) page.dataset.settling = 'true';
    else delete page.dataset.settling;
  });

  const mutations = new MutationObserver(schedule);

  mutations.observe(page, { childList: true, subtree: true });
  sizes.observe(page);
  watchChildren();

  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);

    unwatchSettling();
    mutations.disconnect();
    sizes.disconnect();
    releaseStarts();
  };
};
