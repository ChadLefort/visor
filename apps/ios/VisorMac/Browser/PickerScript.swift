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

  static let measure = #"""
    function (maxHtml) {
      const el = this && this.nodeType === 1 ? this : null;
      // An element in a same-origin frame measures from the top page, which is what the screenshot shows.
      let top = window;
      let offsetX = 0;
      let offsetY = 0;
      try {
        while (top.frameElement) {
          const frame = top.frameElement.getBoundingClientRect();
          offsetX += frame.left + top.frameElement.clientLeft;
          offsetY += frame.top + top.frameElement.clientTop;
          top = top.parent;
        }
      } catch { /* Cross-origin frames stop inspection at the last accessible parent. */ }
      const viewport = { x: top.scrollX, y: top.scrollY, width: top.innerWidth, height: top.innerHeight };
      const page = { viewport, url: top.location.href, title: top.document.title };

      if (!el) return page;

      const part = (node) => {
        if (node.id) return '#' + CSS.escape(node.id);
        const tag = node.localName;
        const classes = [...node.classList].slice(0, 2).map((name) => '.' + CSS.escape(name)).join('');
        const parent = node.parentElement;
        const same = parent ? [...parent.children].filter((child) => child.localName === tag) : [];
        return tag + classes + (same.length > 1 ? ':nth-of-type(' + (same.indexOf(node) + 1) + ')' : '');
      };
      const path = [];
      for (let node = el; node && node.nodeType === 1 && path.length < 5; node = node.parentElement) {
        path.unshift(part(node));
        if (node.id) break;
      }

      const style = getComputedStyle(el);
      const names = ['display', 'position', 'width', 'height', 'margin', 'padding', 'gap', 'color',
        'background-color', 'font-family', 'font-size', 'font-weight', 'line-height', 'border',
        'border-radius'];
      const styles = {};
      for (const name of names) {
        const value = style.getPropertyValue(name);
        if (value && value !== 'none' && value !== 'normal' && value !== '0px') styles[name] = value;
      }

      const html = el.outerHTML.length > maxHtml ? el.outerHTML.slice(0, maxHtml) + '\n…' : el.outerHTML;
      const text = (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 200);

      // Routers, Suspense and providers wrap every component; they say nothing about this one.
      const internal = /^(Lazy|Suspense|Fragment|StrictMode|Profiler|Outlet\w*|Match\w*|Router\w*|\w*Provider|\w*Context|\w*Boundary)$/;
      const named = (type) => {
        const name = type && (type.displayName || type.name || (type.render && (type.render.displayName || type.render.name)));
        return name && !internal.test(name) ? name : undefined;
      };
      // A stack points into the compiled module, whose lines aren't the source's, so only its file.
      const fromStack = (stack) => {
        const lines = String(stack || '').split('\n');
        for (const line of lines) {
          const match = line.match(/(https?:\/\/[^\s)]+?):\d+:\d+/);
          if (match && !/node_modules|react-dom|react\.|chunk-|\.vite\/deps/.test(match[1]))
            return new URL(match[1]).pathname.replace(/^\/@fs/, '');
        }
      };
      const react = () => {
        let node = el;
        let fiber;
        for (; node && !fiber; node = node.parentElement) {
          const key = Object.keys(node).find((name) => name.startsWith('__reactFiber$'));
          if (key) fiber = node[key];
        }
        if (!fiber) return;
        const components = [];
        let file;
        for (let at = fiber; at && components.length < 6; at = at.return) {
          const name = typeof at.type === 'string' ? undefined : named(at.type);
          if (!name) continue;
          components.unshift(name);
          if (!file && at._debugSource) file = at._debugSource.fileName + ':' + at._debugSource.lineNumber;
          if (!file && at._debugStack) file = fromStack(at._debugStack.stack);
        }
        if (!file && fiber._debugSource) file = fiber._debugSource.fileName + ':' + fiber._debugSource.lineNumber;
        if (!file && fiber._debugStack) file = fromStack(fiber._debugStack.stack);
        return { framework: 'React', components, file };
      };
      const vue = () => {
        for (let node = el; node; node = node.parentElement) {
          const instance = node.__vueParentComponent || (node.__vue__ && { type: node.__vue__.$options, parent: null });
          if (!instance) continue;
          const components = [];
          let file;
          for (let at = instance; at && components.length < 6; at = at.parent) {
            const type = at.type || {};
            const name = type.name || type.__name || (type.__file && type.__file.split('/').pop().replace(/\.vue$/, ''));
            if (name) components.unshift(name);
            if (!file && type.__file) file = type.__file;
          }
          return { framework: 'Vue', components, file };
        }
      };
      const svelte = () => {
        for (let node = el; node; node = node.parentElement) {
          const meta = node.__svelte_meta;
          if (meta && meta.loc) return { framework: 'Svelte', components: [], file: meta.loc.file + ':' + meta.loc.line };
        }
      };
      const angular = () => {
        const ng = window.ng;
        const component = ng && ng.getOwningComponent && ng.getOwningComponent(el);
        if (component) return { framework: 'Angular', components: [component.constructor.name] };
      };
      let source;
      for (const find of [react, vue, svelte, angular]) {
        try { source = find(); } catch { /* Page framework internals may be absent or throw while the page changes. */ source = undefined; }
        if (source) break;
      }

      const box = el.getBoundingClientRect();
      return {
        ...page,
        element: { selector: path.join(' > '), html, text, styles, ...(source ? { source } : {}) },
        rect: {
          x: box.x + offsetX + top.scrollX,
          y: box.y + offsetY + top.scrollY,
          width: box.width,
          height: box.height,
        },
      };
    }
    """#

  static let find = """
    const marked = token ? document.querySelector('[data-visor-pick="' + CSS.escape(token) + '"]') : null;
    if (marked) marked.removeAttribute('data-visor-pick');
    const element = marked || (token ? document.elementFromPoint(x, y) : null);

    """
}
