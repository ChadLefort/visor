import type {
  ExtensionControlAction,
  ExtensionControlRefusal,
} from '@visor/shared/browser/browser-extension-control';

export type DomRequest = {
  action: Exclude<ExtensionControlAction, { type: 'screenshot' }>;
  origin: string;
  generation: string;
  page: string;
  expiresAt: number;
};

type Observation = {
  generation: string;
  nodes: Map<string, { element: Element; identity: string }>;
  refs: WeakMap<Element, string>;
  next: number;
};

declare global {
  interface Window {
    __visorControlObservation?: Observation;
  }
}

export type DomResult =
  | { outcome: 'executed'; text: string }
  | { outcome: 'refused'; reason: ExtensionControlRefusal }
  | { outcome: 'unknown' };

// Serialized by Chrome: all runtime dependencies must stay inside this isolated-world function.
export const clearControlObservation = () => {
  delete window.__visorControlObservation;
};

export const controlDom = (request: DomRequest): DomResult => {
  const refused = (reason: ExtensionControlRefusal): DomResult => ({ outcome: 'refused', reason });
  const done = (text: string): DomResult => ({ outcome: 'executed', text });
  const expired = () => !Number.isSafeInteger(request.expiresAt) || request.expiresAt <= Date.now();

  // Chrome can queue injection behind a blocked renderer after the caller has timed out.
  if (
    expired() ||
    window !== window.top ||
    location.origin !== request.origin ||
    !/^https?:$/.test(location.protocol)
  ) {
    return refused('refused');
  }

  const visible = (element: Element) =>
    element.isConnected &&
    element.ownerDocument === document &&
    !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
    window.__visorDomCapture?.visible(element) === true;

  const textVisible = (node: Text) =>
    window.__visorDomCapture?.textVisible(node, node.length) === true;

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

  const plain = (text: string, limit: number) =>
    text.replaceAll(/\s+/g, ' ').trim().slice(0, limit);

  const disabled = (element: Element) => element.matches(':disabled, [aria-disabled="true"]');

  const holdsInput = (element: Element) => element.matches('form, input, textarea, select');

  // oxlint-disable-next-line visor/comments -- pages reuse an element for something else, like a row that became another person's
  const identityOf = (element: Element) =>
    JSON.stringify([
      element.tagName,
      ...['aria-label', 'type', 'name', 'href', 'action', 'formaction'].map((name) =>
        element.getAttribute(name),
      ),
      holdsInput(element) ? '' : plain(element.textContent ?? '', 500),
    ]);

  const shownText = (element: Element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    let current = walker.nextNode();

    while (current && parts.length < 50) {
      if (current instanceof Text && textVisible(current)) parts.push(current.data);

      current = walker.nextNode();
    }

    return parts.join(' ');
  };

  const labelOf = (element: Element) => {
    const said = element.getAttribute('aria-label');

    if (said) return plain(said, 200);

    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      if (/^(submit|button|reset)$/.test(element.type)) return plain(element.value, 200);

      const label = element.labels?.[0];

      return plain((label && shownText(label)) || element.placeholder, 200);
    }

    return holdsInput(element) ? '' : plain(shownText(element), 200);
  };

  const { action } = request;

  if (action.type === 'snapshot') {
    const known = window.__visorControlObservation;

    const observation: Observation =
      known?.generation === request.generation
        ? known
        : { generation: request.generation, nodes: new Map(), refs: new WeakMap(), next: 1 };

    window.__visorControlObservation = observation;

    for (const [ref, { element }] of observation.nodes) {
      if (!element.isConnected) observation.nodes.delete(ref);
    }

    const said = new Map<Element, string>();

    const controlLine = (element: Element) => {
      const ref = observation.refs.get(element) ?? `${request.page}e${observation.next++}`;
      const label = labelOf(element);
      const off = disabled(element) ? ' disabled' : '';

      observation.refs.set(element, ref);
      observation.nodes.set(ref, { element, identity: identityOf(element) });
      said.set(element, label);

      return `[${ref}] ${element.tagName.toLowerCase()} ${JSON.stringify(label)}${off}`;
    };

    const textLine = (node: Text, element: Element) => {
      if (element.closest('textarea, select, option') || !textVisible(node)) return '';

      const text = plain(node.data, 500);
      const control = element.closest('button, a[href], [role="button"], [role="link"]');

      return control && said.get(control)?.includes(text) ? '' : text;
    };

    const lineOf = (node: Node) => {
      const element = node instanceof Element ? node : node.parentElement;

      if (
        !element ||
        !visible(element) ||
        element.closest('script, style, noscript, [contenteditable]') ||
        secret(element)
      ) {
        return '';
      }

      if (node instanceof Text) return textLine(node, element);

      return element.matches(
        'button, a[href], input, textarea, select, form, [role="button"], [role="link"], [role="textbox"]',
      )
        ? controlLine(element)
        : '';
    };

    const walker = document.createTreeWalker(
      document.body ?? document.documentElement,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    );

    const lines: string[] = [];
    let count = 0;
    let size = 0;
    let current = walker.nextNode();

    while (current && count++ < 5000 && lines.length < 200 && size < 24_000) {
      const line = lineOf(current);

      if (line) lines.push(line);

      size += line.length;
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

  const seen =
    'node' in action && window.__visorControlObservation?.generation === request.generation
      ? window.__visorControlObservation.nodes.get(action.node)
      : undefined;

  const element = seen?.element;

  if ('node' in action) {
    if (!element?.isConnected) return refused('stale');

    if (identityOf(element) !== seen?.identity) return refused('changed');

    if (disabled(element)) return refused('disabled');

    if (!visible(element)) element.scrollIntoView({ block: 'center', behavior: 'instant' });

    if (!visible(element)) return refused('hidden');
  }

  if (expired()) return refused('refused');

  try {
    if (action.type === 'click') {
      if (!(element instanceof HTMLElement)) return refused('not-clickable');

      element.click();
    } else if (action.type === 'fill') {
      if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
        return refused('not-field');
      }

      if (secret(element)) return refused('secret');

      if (
        element.readOnly ||
        (element instanceof HTMLInputElement &&
          !['text', 'email', 'search', 'tel', 'url'].includes(element.type))
      ) {
        return refused('not-field');
      }

      const prototype =
        element instanceof HTMLInputElement
          ? HTMLInputElement.prototype
          : HTMLTextAreaElement.prototype;

      const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');

      if (!descriptor?.set) return refused('not-field');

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

      if (!form || !form.isConnected || form.ownerDocument !== document) return refused('no-form');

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
        return refused('refused');
      }

      location.assign(url.href);
    }

    return done(
      'Done. Look at the page to see what came of it, and never repeat the action blindly.',
    );
  } catch {
    return { outcome: 'unknown' };
  }
};
