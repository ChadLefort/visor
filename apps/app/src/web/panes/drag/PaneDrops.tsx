import { PANE_LIMITS } from '@visor/shared/panes/window-panes';
import { useEffect } from 'react';
import type { RefObject } from 'react';
import { useStore } from 'zustand';

import { place } from '../stage/actions';
import { inWorkspace, PAGE_DRAG, paneWindow, useCanSplit } from '../window/pane-window';
import { aimAt, paneDrag } from './pane-drag';
import './assets/pane-drops.css';

const TEXT_FIELDS = 'input, textarea, [contenteditable]:not([contenteditable="false"])';

const inTextField = (target: EventTarget | null) => {
  const element = target instanceof Text ? target.parentElement : target;

  return element instanceof Element && Boolean(element.closest(TEXT_FIELDS));
};

// oxlint-disable-next-line visor/comments -- a link dropped on a text field is typed there
const bringsPage = ({ dataTransfer, target }: DragEvent) => {
  const types = dataTransfer?.types ?? [];

  return types.includes(PAGE_DRAG) && !(types.includes('text/uri-list') && inTextField(target));
};

// oxlint-disable-next-line visor/comments -- a page of another site can put anything in the drag
const ownPage = (href: string) => {
  const { appRouter } = paneWindow.getState();

  return /^\/(?!\/)/.test(href) && Boolean(appRouter && inWorkspace(appRouter, href));
};

const clearAim = () => paneDrag.setState({ aim: undefined });

const finish = () => {
  clearAim();
  paneWindow.setState({ dragging: false });
};

const listen = (area: HTMLElement, signal: AbortSignal) => {
  // oxlint-disable-next-line visor/comments -- a page alone can end above the bottom of the window
  const around = area.parentElement ?? area;

  const aim = (event: DragEvent) => {
    if (!bringsPage(event) || !event.dataTransfer) {
      clearAim();

      return;
    }

    const next = aimAt(area, { x: event.clientX, y: event.clientY });

    paneDrag.setState({ aim: next });

    if (!next) return;

    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
  };

  const drop = (event: DragEvent) => {
    const next = paneDrag.getState().aim;
    const data = event.dataTransfer;
    const href = bringsPage(event) && data?.getData(PAGE_DRAG);

    finish();

    if (!next || !href || !ownPage(href)) return;

    event.preventDefault();
    event.stopPropagation();

    void place({ href }, next.drop);
  };

  const leave = ({ relatedTarget }: DragEvent) => {
    if (!(relatedTarget instanceof Node) || !around.contains(relatedTarget)) clearAim();
  };

  around.addEventListener('dragenter', aim, { capture: true, signal });
  around.addEventListener('dragover', aim, { capture: true, signal });
  around.addEventListener('drop', drop, { capture: true, signal });
  around.addEventListener('dragleave', leave, { signal });
  window.addEventListener('dragend', finish, { capture: true, signal });
  window.addEventListener('drop', finish, { signal });
};

export const PaneDrops = ({ area }: { area: RefObject<HTMLElement | null> }) => {
  const allowed = useCanSplit();
  const aim = useStore(paneDrag, (state) => state.aim);
  const carried = useStore(paneDrag, (state) => state.carried);

  useEffect(() => {
    const element = area.current;

    if (!element || !allowed) return undefined;

    const listening = new AbortController();

    listen(element, listening.signal);

    return () => {
      listening.abort();
      clearAim();
    };
  }, [area, allowed]);

  const Icon = carried?.icon;

  return (
    <>
      {aim && (
        <div
          className="pane-drop-zone"
          style={{
            left: aim.lit.x,
            top: aim.lit.y,
            width: aim.lit.width,
            height: aim.lit.height,
          }}
        >
          {aim.drop.full && <span>{PANE_LIMITS.panes} panes is the most.</span>}
        </div>
      )}
      {carried && Icon && (
        <div
          className="pane-drag-chip"
          aria-hidden="true"
          style={{ left: carried.x, top: carried.y }}
        >
          <Icon size={14} />
          <span>{carried.title}</span>
        </div>
      )}
    </>
  );
};
