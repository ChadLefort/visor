import { newTabWalk } from '@visor/shared/browser/new-tab-walk';
import type { WalkStep } from '@visor/shared/browser/new-tab-walk';
import { VIM_SELECTOR } from '@visor/ui/vim/dom';
import { useRef } from 'react';
import type { KeyboardEvent, RefObject } from 'react';

const STEPS: Partial<Record<string, WalkStep>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

const frameOf = (tile: HTMLElement) => {
  const { x, y, width, height } = tile.getBoundingClientRect();

  return { x, y, width, height, tile };
};

export const useTileKeys = (field: RefObject<HTMLInputElement | null>) => {
  const tiles = useRef<HTMLDivElement>(null);
  const all = () => [...(tiles.current?.querySelectorAll<HTMLElement>(VIM_SELECTOR.item) ?? [])];

  const walk = (from: HTMLElement, step: WalkStep) => {
    const frames = all().map(frameOf);
    const here = frames.find(({ tile }) => tile === from);
    const next = here && newTabWalk(here, step, frames);

    if (next) next.tile.focus();
    else if (step === 'up') field.current?.focus();
  };

  return {
    tiles,
    enter: () => all()[0]?.focus(),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const { target, key, altKey, ctrlKey, metaKey, shiftKey } = event;

      if (altKey || ctrlKey || metaKey || shiftKey || !(target instanceof HTMLElement)) return;

      const step = STEPS[key];

      if (key === 'Escape') field.current?.focus();
      else if (step && target.matches(VIM_SELECTOR.item)) {
        event.preventDefault();
        walk(target, step);
      }
    },
  };
};
