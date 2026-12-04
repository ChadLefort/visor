import type { ExtensionControlAction } from '@visor/shared/browser/browser-extension-control';

export type DomRequest = {
  action: Exclude<ExtensionControlAction, { type: 'screenshot' }>;
  origin: string;
  generation: string;
  snapshot: string;
  expiresAt: number;
};

type Observation = {
  generation: string;
  snapshot: string;
  document: Document;
  url: string;
  x: number;
  y: number;
  nodes: Map<string, Element>;
  observer: MutationObserver;
  dirty: boolean;
};

declare global {
  interface Window {
    __visorControlObservation?: Observation;
  }
}

export type DomResult = {
  outcome: 'not-executed' | 'executed' | 'unknown';
  text: string;
};

// Serialized by Chrome: all runtime dependencies must stay inside this isolated-world function.
export const clearControlObservation = () => {
  const observation = window.__visorControlObservation;

  if (!observation) return;

  observation.dirty = true;
  observation.observer.disconnect();
  observation.nodes.clear();
  delete window.__visorControlObservation;
};

export const controlDom = (request: DomRequest): DomResult => {
  const refused = (text: string): DomResult => ({ outcome: 'not-executed', text });
  const done = (text: string): DomResult => ({ outcome: 'executed', text });
  const expired = () => !Number.isSafeInteger(request.expiresAt) || request.expiresAt <= Date.now();

  // Chrome can queue injection behind a blocked renderer after the caller has timed out.
  if (expired()) return refused('Command expired.');

  if (
    window !== window.top ||
    location.origin !== request.origin ||
    !/^https?:$/.test(location.protocol)
  ) {
    return refused('Source authority changed.');
  }

  const bounds = (element: Element) => {
    if (
      !element.isConnected ||
      element.ownerDocument !== document ||
      element.closest('[hidden], [inert], [aria-hidden="true"]')
    ) {
      return null;
    }

    return window.__visorDomCapture?.bounds(element) ?? null;
  };

  const visible = (element: Element) => {
    const clip = bounds(element);
    const box = element.getBoundingClientRect();

    return (
      clip &&
      box.width > 0 &&
      box.height > 0 &&
      box.right > clip.left &&
      box.bottom > clip.top &&
      box.left < clip.right &&
      box.top < clip.bottom
    );
  };

  const secret = (element: Element) => {
    const autocomplete = (element.getAttribute('autocomplete') ?? '').toLowerCase().split(/\s+/);

    return (
      element.matches('input[type="password"], input[type="hidden"]') ||
      autocomplete.some((value) =>
        [
          'current-password',
          'new-password',
          'one-time-code',
          'webauthn',
          'cc-number',
          'cc-csc',
        ].includes(value),
      )
    );
  };

  const { action } = request;

  if (action.type === 'snapshot') {
    window.__visorControlObservation?.observer.disconnect();

    const nodes = new Map<string, Element>();

    const observation: Observation = {
      generation: request.generation,
      snapshot: request.snapshot,
      document,
      url: location.href,
      x: scrollX,
      y: scrollY,
      nodes,
      observer: new MutationObserver(() => {
        observation.dirty = true;
        observation.observer.disconnect();
        observation.nodes.clear();
      }),
      dirty: false,
    };

    observation.observer.observe(document, {
      subtree: true,
      attributes: true,
      childList: true,
      characterData: true,
    });
    window.__visorControlObservation = observation;

    const lines: string[] = [];

    const walker = document.createTreeWalker(
      document.body ?? document.documentElement,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    );

    let count = 0;
    let size = 0;
    let current = walker.nextNode();

    while (current && count++ < 5000 && lines.length < 200 && size < 24_000) {
      const element = current instanceof Element ? current : current.parentElement;

      if (
        element &&
        visible(element) &&
        !element.closest('script, style, noscript, [contenteditable]') &&
        !secret(element)
      ) {
        if (
          current instanceof Element &&
          current.matches(
            'button, a[href], input, textarea, select, form, [role="button"], [role="link"], [role="textbox"]',
          )
        ) {
          const ref = crypto.randomUUID();
          const label = (current.getAttribute('aria-label') ?? '').slice(0, 200);
          const line = `[${ref}] ${current.tagName.toLowerCase()} ${JSON.stringify(label)}`;

          nodes.set(ref, current);
          lines.push(line);
          size += line.length;
        } else if (
          current.nodeType === Node.TEXT_NODE &&
          !element.closest('textarea, select, option')
        ) {
          const range = document.createRange();

          range.selectNode(current);

          const rect = range.getBoundingClientRect();
          const clip = bounds(element);

          if (
            clip &&
            rect.width > 0 &&
            rect.height > 0 &&
            rect.top >= clip.top &&
            rect.bottom <= clip.bottom &&
            rect.left >= clip.left &&
            rect.right <= clip.right
          ) {
            const text = (current.textContent ?? '').replaceAll(/\s+/g, ' ').trim().slice(0, 500);

            if (text) {
              lines.push(text);
              size += text.length;
            }
          }
        }
      }

      current = walker.nextNode();
    }

    return done(
      JSON.stringify({
        url: `${location.origin}${location.pathname}`,
        content: lines,
        truncated: Boolean(current),
      }),
    );
  }

  const observation = window.__visorControlObservation;

  if (
    !observation ||
    observation.generation !== request.generation ||
    observation.document !== document ||
    observation.snapshot !== request.snapshot ||
    observation.url !== location.href ||
    observation.dirty ||
    observation.observer.takeRecords().length ||
    observation.x !== scrollX ||
    observation.y !== scrollY
  ) {
    observation?.observer.disconnect();
    observation?.nodes.clear();
    delete window.__visorControlObservation;

    return refused('Stale snapshot. Inspect the page again.');
  }

  const element = 'node' in action ? observation.nodes.get(action.node) : undefined;

  if (
    'node' in action &&
    (!element || !visible(element) || element.matches(':disabled, [aria-disabled="true"]'))
  ) {
    return refused('Stale or unavailable element. Inspect the page again.');
  }

  if (expired()) return refused('Command expired.');

  observation.dirty = true;
  observation.observer.disconnect();
  observation.nodes.clear();
  delete window.__visorControlObservation;

  try {
    if (action.type === 'click') {
      if (!(element instanceof HTMLElement)) return refused('Element cannot be clicked.');

      element.click();
    } else if (action.type === 'fill') {
      if (
        !(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) ||
        element.readOnly ||
        secret(element) ||
        (element instanceof HTMLInputElement &&
          !['text', 'email', 'search', 'tel', 'url'].includes(element.type))
      ) {
        return refused('Only ordinary text fields may be filled.');
      }

      const prototype =
        element instanceof HTMLInputElement
          ? HTMLInputElement.prototype
          : HTMLTextAreaElement.prototype;

      const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');

      if (!descriptor?.set) return refused('Text field is unavailable.');

      descriptor.set.call(element, action.text);
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (action.type === 'submit') {
      const form =
        element instanceof HTMLFormElement
          ? element
          : element instanceof HTMLButtonElement || element instanceof HTMLInputElement
            ? element.form
            : null;

      if (!form || !form.isConnected || form.ownerDocument !== document) {
        return refused('Choose a visible form or submit button.');
      }

      if (
        (element instanceof HTMLButtonElement && element.type === 'submit') ||
        (element instanceof HTMLInputElement && ['submit', 'image'].includes(element.type))
      ) {
        HTMLFormElement.prototype.requestSubmit.call(form, element);
      } else {
        HTMLFormElement.prototype.requestSubmit.call(form);
      }
    } else if (action.type === 'scroll') {
      window.scrollBy({ left: action.x, top: action.y, behavior: 'instant' });
    } else if (action.type === 'navigate') {
      const url = new URL(action.url);

      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        return refused('Invalid navigation URL.');
      }

      location.assign(url.href);
    }

    return done(
      'Action dispatched. Inspect the page before taking another action; do not replay. Navigation may revoke control.',
    );
  } catch {
    return {
      outcome: 'unknown',
      text: 'The action may have executed. Inspect the page; do not replay.',
    };
  }
};
