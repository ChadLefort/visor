import type { PickerResult } from './picker-result';

// Chrome serializes this function without its imports into the isolated world.
export const installPicker = (
  nonce: string,
  policy: {
    maxHtml: number;
    expiresAt: number;
    // EXTENSION_PICK_LIMITS, passed in since the page gets no imports.
    limits: { text: number; selector: number; styleValue: number };
  },
) => {
  if (window !== window.top) throw new Error('Choose an element in the top-level page.');

  window.dispatchEvent(new Event('visor-extension-cancel-picker'));

  const overlay = document.createElement('div');
  const shadow = overlay.attachShadow({ mode: 'closed' });
  const outline = document.createElement('div');
  const hint = document.createElement('div');
  const previousFocus = document.activeElement;

  overlay.style.cssText =
    'all:initial;position:fixed;inset:0;pointer-events:auto;z-index:2147483647';
  outline.style.cssText =
    'position:fixed;pointer-events:none;outline:2px solid #4f46e5;background:#4f46e51a';
  hint.style.cssText =
    'all:initial;position:fixed;top:12px;left:12px;max-width:360px;padding:10px;background:#111;color:#fff;font:14px sans-serif;pointer-events:none;z-index:2147483647';
  hint.textContent =
    'Choose an element for Visor, or Tab to a control and press Enter. Esc cancels.';
  shadow.append(outline, hint);
  overlay.tabIndex = -1;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', hint.textContent);
  document.documentElement.prepend(overlay);
  overlay.focus({ preventScroll: true });

  let finished = false;

  const cleanup = () => {
    if (finished) return;

    finished = true;

    if (
      document.activeElement === overlay &&
      previousFocus instanceof HTMLElement &&
      previousFocus.isConnected
    ) {
      previousFocus.focus({ preventScroll: true });
    }

    overlay.remove();
    clearTimeout(timer);
    document.removeEventListener('pointermove', move, true);
    document.removeEventListener('focusin', focus, true);
    document.removeEventListener('click', choose, true);
    document.removeEventListener('keydown', key, true);
    document.removeEventListener('keydown', dismiss, true);
    window.removeEventListener('pagehide', cleanup);
    window.removeEventListener('visor-extension-cancel-picker', cleanup);
  };

  const finish = (result: PickerResult['result']) => {
    if (finished) return;

    cleanup();
    // Chrome must paint without the picker before taking the screenshot.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        void chrome.runtime.sendMessage({ action: 'pick-result', nonce, result }).then(
          (reply: unknown) => {
            if (typeof reply === 'object' && reply !== null && 'ok' in reply && reply.ok === true) {
              return;
            }

            const reason =
              typeof reply === 'object' && reply !== null && 'error' in reply
                ? reply.error
                : undefined;

            if (result) showFailure(typeof reason === 'string' ? reason : undefined);
          },
          () => {
            if (result) showFailure();
          },
        );
      }),
    );
  };

  const showFailure = (reason?: string) => {
    hint.textContent =
      reason ?? 'Capture was not confirmed. Check the Visor draft before trying again.';
    hint.setAttribute('role', 'status');
    document.documentElement.append(hint);
    setTimeout(() => hint.remove(), 8000);
  };

  const cancel = () => finish(null);

  const dismiss = (event: KeyboardEvent) => {
    if (!event.isTrusted || event.key !== 'Escape') return;

    event.preventDefault();
    event.stopImmediatePropagation();
    cancel();
  };

  const key = (event: KeyboardEvent) => {
    if (!event.isTrusted) return;

    const target = document.activeElement;

    if (event.key !== 'Enter' || !(target instanceof HTMLElement) || target === overlay) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    selectElement(target);
  };

  const elementAt = (event: MouseEvent) =>
    document.elementsFromPoint(event.clientX, event.clientY).find((element) => element !== overlay);

  const highlight = (target?: Element) => {
    if (!target || target === overlay) return;

    const rect = target.getBoundingClientRect();

    outline.style.left = `${rect.x}px`;
    outline.style.top = `${rect.y}px`;
    outline.style.width = `${rect.width}px`;
    outline.style.height = `${rect.height}px`;
  };

  const move = (event: PointerEvent) => highlight(elementAt(event));

  const focus = (event: FocusEvent) =>
    highlight(event.target instanceof Element ? event.target : undefined);

  const blocked =
    'input,textarea,select,option,script,style,iframe,object,embed,canvas,svg,video,audio,[contenteditable],[hidden],[aria-hidden="true"],[autocomplete]';

  const visibleText = (node: Text) => {
    if (!node.parentElement) return false;

    const bounds = window.__visorDomCapture?.bounds(node.parentElement);

    if (!bounds) return false;

    const range = document.createRange();

    range.setStart(node, 0);
    range.setEnd(node, Math.min(node.length, policy.limits.text));

    const rects = Array.from(range.getClientRects()).filter(
      (rect) => rect.width > 0 && rect.height > 0,
    );

    return (
      rects.length > 0 &&
      rects.every(
        (rect) =>
          rect.left >= bounds.left &&
          rect.top >= bounds.top &&
          rect.right <= bounds.right &&
          rect.bottom <= bounds.bottom,
      )
    );
  };

  const contentOf = (target: Element) => {
    let remaining = policy.limits.text;

    const clone = (node: Node, depth: number): Node | null => {
      if (--remaining < 0 || depth > 12) return null;

      if (node instanceof Text) {
        return visibleText(node)
          ? document.createTextNode(node.data.slice(0, policy.limits.text))
          : null;
      }

      if (!(node instanceof HTMLElement) || node.matches(blocked) || node === overlay) return null;

      if (
        !/^(a|abbr|article|aside|b|blockquote|br|button|code|dd|div|dl|dt|em|figcaption|figure|footer|h[1-6]|header|hr|i|img|label|li|main|nav|ol|p|pre|s|section|small|span|strong|sub|sup|table|tbody|td|th|thead|time|tr|u|ul)$/.test(
          node.localName,
        )
      ) {
        return null;
      }

      const bounds = window.__visorDomCapture?.bounds(node);

      if (
        !bounds ||
        !Array.from(node.getClientRects()).some(
          (rect) =>
            rect.width > 0 &&
            rect.height > 0 &&
            rect.right > bounds.left &&
            rect.bottom > bounds.top &&
            rect.left < bounds.right &&
            rect.top < bounds.bottom,
        )
      ) {
        return null;
      }

      const copy = document.createElement(node.localName);

      for (const child of node.childNodes) {
        if (remaining <= 0) break;

        const safe = clone(child, depth + 1);

        if (safe) copy.append(safe);
      }

      return copy;
    };

    const copy = clone(target, 0);

    return {
      html: copy instanceof HTMLElement ? copy.outerHTML.slice(0, policy.maxHtml) : '',
      text: (copy?.textContent ?? '').slice(0, policy.limits.text),
    };
  };

  const selectorOf = (target: Element) => {
    const parts: string[] = [];
    let current: Element | null = target;

    while (current && parts.length < 12) {
      const name = current.localName;

      const siblings: Element[] = current.parentElement
        ? Array.from(current.parentElement.children).filter((sibling) => sibling.localName === name)
        : [current];

      parts.unshift(`${CSS.escape(name)}:nth-of-type(${siblings.indexOf(current) + 1})`);
      current = current.parentElement;
    }

    return parts.join(' > ').slice(0, policy.limits.selector);
  };

  const stylesOf = (target: Element) => {
    const computed = getComputedStyle(target);
    const styles: Record<string, string> = {};

    for (const name of [
      'display',
      'position',
      'color',
      'background-color',
      'font-family',
      'font-size',
      'font-weight',
      'line-height',
      'padding',
      'margin',
      'border',
      'border-radius',
      'gap',
      'align-items',
      'justify-content',
      'width',
      'height',
    ]) {
      const value = computed.getPropertyValue(name);

      if (!/url\s*\(|https?:|data:/i.test(value)) {
        styles[name] = value.slice(0, policy.limits.styleValue);
      }
    }

    return styles;
  };

  const selectElement = (target: Element) => {
    const rect = target.getBoundingClientRect();

    if (target.closest(blocked) || rect.width <= 0 || rect.height <= 0) {
      cancel();

      return;
    }

    finish({
      viewport: { width: innerWidth, height: innerHeight, scrollX, scrollY },
      box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      element: {
        selector: selectorOf(target),
        ...contentOf(target),
        styles: stylesOf(target),
      },
    });
  };

  const choose = (event: MouseEvent) => {
    if (!event.isTrusted) return;

    event.preventDefault();
    event.stopImmediatePropagation();

    const target =
      event.detail === 0 && event.target instanceof Element ? event.target : elementAt(event);

    if (target) selectElement(target);
  };

  const timer = setTimeout(cancel, Math.max(0, policy.expiresAt - Date.now()));

  document.addEventListener('pointermove', move, true);
  document.addEventListener('focusin', focus, true);
  document.addEventListener('click', choose, true);
  document.addEventListener('keydown', key, true);
  document.addEventListener('keydown', dismiss, true);
  window.addEventListener('pagehide', cleanup, { once: true });
  window.addEventListener('visor-extension-cancel-picker', cleanup, { once: true });
};

export const cancelPicker = () => window.dispatchEvent(new Event('visor-extension-cancel-picker'));
