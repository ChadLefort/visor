enum PickerScript {
  static let overlay = #"""
    const previous = window.__visorPick;
    if (previous) previous.cancel();
    return await new Promise((resolve) => {
      const host = document.createElement('div');
      const shadow = host.attachShadow({ mode: 'closed' });
      const canvas = document.createElement('canvas');
      const label = document.createElement('div');
      const style = document.createElement('style');
      const listeners = new AbortController();
      const options = { capture: true, signal: listeners.signal };
      let done = false;
      let last;

      host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;cursor:default;pointer-events:auto';
      // Chrome's inspector reaches elements a page takes out of pointer events; while the overlay covers the page, so
      // can this picker's hit tests.
      const reach = document.createElement('style');
      reach.textContent = '*{pointer-events:auto!important}';
      style.textContent = [
        'canvas{position:fixed;inset:0;pointer-events:none}',
        '.label{position:fixed;display:none;min-width:150px;max-width:320px;padding:6px 8px;border-radius:4px;background:#fff;color:#222;box-shadow:0 2px 8px rgba(0,0,0,.3);font:11px/1.45 system-ui,-apple-system,sans-serif;pointer-events:none}',
        '.head{display:flex;gap:12px;justify-content:space-between;padding-bottom:3px}',
        '.name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.tag{color:#881280}',
        '.names{color:#1a1aa6}',
        '.size{flex-shrink:0;color:#888}',
        '.row{display:flex;gap:12px;justify-content:space-between;border-top:1px solid #eee;padding-top:2px}',
        '.row span:first-child{color:#666}',
        '.row span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.swatch{display:inline-block;width:9px;height:9px;margin-right:4px;border:1px solid #bbb;vertical-align:-1px}',
      ].join('');
      label.className = 'label';
      shadow.append(style, canvas, label);

      const under = (x, y) => document.elementsFromPoint(x, y).find((element) => element !== host);
      const px = (value) => parseFloat(value) || 0;
      const sides = (style, name, suffix = '') => ({
        top: px(style.getPropertyValue(name + '-top' + suffix)),
        right: px(style.getPropertyValue(name + '-right' + suffix)),
        bottom: px(style.getPropertyValue(name + '-bottom' + suffix)),
        left: px(style.getPropertyValue(name + '-left' + suffix)),
      });
      const inset = (box, by) => ({
        x: box.x + by.left,
        y: box.y + by.top,
        width: Math.max(0, box.width - by.left - by.right),
        height: Math.max(0, box.height - by.top - by.bottom),
      });
      const outset = (box, by) => ({
        x: box.x - by.left,
        y: box.y - by.top,
        width: box.width + by.left + by.right,
        height: box.height + by.top + by.bottom,
      });

      // The colours Chrome's inspector highlights margin, border, padding and content with, as the desktop's picker.
      const ring = (context, outer, inner, color) => {
        context.beginPath();
        context.rect(outer.x, outer.y, outer.width, outer.height);
        if (inner) context.rect(inner.x, inner.y, inner.width, inner.height);
        context.fillStyle = color;
        context.fill('evenodd');
      };

      const text = (tag, content, name) => {
        const element = document.createElement(tag);
        element.textContent = content;
        if (name) element.className = name;
        return element;
      };

      const swatch = (color) => {
        const element = text('i', '', 'swatch');
        element.style.background = color;
        return element;
      };

      const row = (name, value, color) => {
        const line = text('div', '', 'row');
        const shown = text('span', '');
        if (color) shown.append(swatch(color));
        shown.append(value);
        line.append(text('span', name), shown);
        return line;
      };

      const describe = (element, box, style) => {
        const classes = [...element.classList].slice(0, 3).map((name) => '.' + name).join('');
        const head = text('div', '', 'head');
        const name = text('span', '', 'name');
        name.append(text('span', element.localName, 'tag'), text('span', (element.id ? '#' + element.id : '') + classes, 'names'));
        head.append(name, text('span', Math.round(box.width * 100) / 100 + ' × ' + Math.round(box.height * 100) / 100, 'size'));
        label.replaceChildren(head);
        label.append(row('Color', style.color, style.color));
        label.append(row('Font', style.fontSize + ' ' + style.fontFamily.split(',')[0].replace(/["']/g, '')));
        const background = style.backgroundColor;
        if (background && background !== 'rgba(0, 0, 0, 0)' && background !== 'transparent') {
          label.append(row('Background', background, background));
        }
        if (style.padding !== '0px') label.append(row('Padding', style.padding));
        if (style.margin !== '0px') label.append(row('Margin', style.margin));
        label.style.display = 'block';

        const width = label.offsetWidth;
        const height = label.offsetHeight;
        const below = box.bottom + 8 + height <= innerHeight;
        const top = below ? box.bottom + 8 : Math.max(4, box.top - height - 8);
        label.style.left = Math.max(4, Math.min(box.left, innerWidth - width - 4)) + 'px';
        label.style.top = top + 'px';
      };

      const highlight = (x, y) => {
        last = { x, y };
        const element = under(x, y);
        const scale = devicePixelRatio || 1;
        canvas.width = innerWidth * scale;
        canvas.height = innerHeight * scale;
        canvas.style.width = innerWidth + 'px';
        canvas.style.height = innerHeight + 'px';
        const context = canvas.getContext('2d');
        context.setTransform(scale, 0, 0, scale, 0, 0);
        context.clearRect(0, 0, innerWidth, innerHeight);

        if (!element) {
          label.style.display = 'none';
          return false;
        }

        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const border = { x: box.x, y: box.y, width: box.width, height: box.height };
        const padding = inset(border, sides(style, 'border', '-width'));
        const content = inset(padding, sides(style, 'padding'));
        const margin = outset(border, sides(style, 'margin'));
        ring(context, margin, border, 'rgba(246, 178, 107, 0.66)');
        ring(context, border, padding, 'rgba(255, 229, 153, 0.66)');
        ring(context, padding, content, 'rgba(147, 196, 125, 0.55)');
        ring(context, content, undefined, 'rgba(111, 168, 220, 0.66)');
        describe(element, box, style);
        return true;
      };

      // The page must paint without the overlay before the screenshot is taken.
      const finish = (point) => {
        if (done) return;
        done = true;
        listeners.abort();
        host.remove();
        reach.remove();
        if (window.__visorPick === picker) delete window.__visorPick;
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(point)));
      };

      // The element itself goes to the page's world through a mark on it, since the page may draw something else at
      // the point by the time it measures.
      const choose = (x, y) => {
        const element = under(x, y);
        const box = element?.getBoundingClientRect();
        if (!box || box.width <= 0 || box.height <= 0) return false;
        const token = crypto.randomUUID();
        element.setAttribute('data-visor-pick', token);
        finish({ x, y, token });
        return true;
      };

      const block = (event) => {
        if (event.target !== host) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      };

      for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick', 'auxclick', 'contextmenu']) {
        window.addEventListener(type, block, options);
      }

      window.addEventListener('pointermove', (event) => highlight(event.clientX, event.clientY), options);
      window.addEventListener('scroll', () => last && highlight(last.x, last.y), options);
      window.addEventListener('resize', () => last && highlight(last.x, last.y), options);
      window.addEventListener('click', (event) => {
        if (!event.isTrusted) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        choose(event.clientX, event.clientY);
      }, options);
      window.addEventListener('keydown', (event) => {
        if (!event.isTrusted || event.key !== 'Escape') return;
        event.preventDefault();
        event.stopImmediatePropagation();
        finish(null);
      }, options);
      window.addEventListener('pagehide', () => finish(null), options);

      // Only Visor's own script world can reach this, never the page's. Its at() puts the pointer on an element, for captures.
      const picker = {
        cancel: () => finish(null),
        at: (selector, take) => {
          const element = [...document.querySelectorAll(selector)].find((found) => {
            const box = found.getBoundingClientRect();
            return box.width > 0 && box.height > 0;
          });
          if (!element) return false;
          element.scrollIntoView({ block: 'center', behavior: 'instant' });
          const box = element.getBoundingClientRect();
          const x = box.left + box.width / 2;
          const y = box.top + box.height / 2;
          return take ? choose(x, y) : highlight(x, y);
        },
      };

      window.__visorPick = picker;
      document.documentElement.append(reach, host);
    });
    """#

  static let find = """
    const marked = token ? document.querySelector('[data-visor-pick="' + CSS.escape(token) + '"]') : null;
    if (marked) marked.removeAttribute('data-visor-pick');
    const element = marked || (token ? document.elementFromPoint(x, y) : null);

    """
}
