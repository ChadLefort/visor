import { releaseStarts, settle } from './start-hold';

// The rows as drawn: each one's id and where it sits in the page's own scroll, so a row added,
// taken away, reordered or pushed down by anything above it reads as a change, and scrolling
// doesn't.
const rowsDrawn = (page: HTMLElement) => {
  const top = page.getBoundingClientRect().top - page.scrollTop;

  return [...page.querySelectorAll<HTMLElement>('.todo-row')]
    .map((row) => `${row.dataset.todo ?? ''}@${Math.round(row.getBoundingClientRect().top - top)}`)
    .join(' ');
};

/**
 * Holds every Start for a moment whenever the rows on screen move, whatever moved them: a todo
 * synced in, a reorder elsewhere, the day turning, a line appearing above the list. Read from what
 * is drawn, so a cause no one thought of is covered too. A ref for the page; leaving it lets every
 * Start go.
 */
export const watchReflow = (page: HTMLElement | null) => {
  if (!page) return;

  let last = rowsDrawn(page);

  const sizes = new ResizeObserver(() => check());

  // What's added later, like the filter bar once the list is read, is watched from then on.
  const watchChildren = () => {
    for (const child of page.children) sizes.observe(child);
  };

  const check = () => {
    watchChildren();

    const next = rowsDrawn(page);

    if (next === last) return;

    last = next;
    settle();
  };

  const mutations = new MutationObserver(check);

  mutations.observe(page, { childList: true, subtree: true });
  sizes.observe(page);
  watchChildren();

  return () => {
    mutations.disconnect();
    sizes.disconnect();
    releaseStarts();
  };
};
