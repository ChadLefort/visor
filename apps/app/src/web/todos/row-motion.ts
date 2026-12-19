import { prefersReducedMotion } from '@visor/ui/controls/disclosure-motion';

const placesOf = (page: HTMLElement) => {
  const top = page.getBoundingClientRect().top - page.scrollTop;

  return [...page.querySelectorAll<HTMLElement>('.todo-row[data-todo]')].map((row) => ({
    row,
    id: row.dataset.todo ?? '',
    top: row.getBoundingClientRect().top - top,
  }));
};

const topsOf = (places: ReturnType<typeof placesOf>) =>
  new Map(places.map(({ id, top }) => [id, top]));

export const animateMoves = (page: HTMLElement | null) => {
  if (!page) return;

  let last = topsOf(placesOf(page));

  const remember = () => {
    last = topsOf(placesOf(page));
  };

  // oxlint-disable-next-line visor/comments -- mutation callbacks run before the browser paints
  // Mutation callbacks run before the browser paints, so a moved row never shows at its new place first.
  const slide = () => {
    for (const animation of page.getAnimations({ subtree: true })) {
      if (animation.id === 'todo-row-move') animation.cancel();
    }

    const places = placesOf(page);
    const style = getComputedStyle(page);
    const duration = Number.parseFloat(style.getPropertyValue('--motion-slow'));
    const easing = style.getPropertyValue('--ease-out').trim();

    if (!prefersReducedMotion()) {
      for (const { row, id, top } of places) {
        const was = last.get(id);
        const by = was === undefined ? 0 : Math.round(was - top);

        if (by !== 0) {
          row.animate([{ translate: `0 ${by}px` }, { translate: '0 0' }], {
            id: 'todo-row-move',
            duration,
            easing,
          });
        }
      }
    }

    last = topsOf(places);
  };

  const mutations = new MutationObserver(slide);
  const sizes = new ResizeObserver(remember);

  mutations.observe(page, { childList: true, subtree: true });
  sizes.observe(page);
  addEventListener('resize', remember);

  return () => {
    mutations.disconnect();
    sizes.disconnect();
    removeEventListener('resize', remember);
  };
};
