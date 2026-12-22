import Foundation

// oxlint-disable-next-line visor/comments -- an isolated world has the page's document but its own globals and prototypes
/// Runs in an isolated world of its own, so the page can neither see it nor answer in its place. It tells the app
/// whether what has the focus takes typing, and scrolls what the reader sees move.
public enum PageScript {
  public static let world = "Visor keys"
  public static let binding = "visorKeys"
  public static let leave = "visorPage.leave()"
  public static let report = "self.visorPage?.report(true)"
  public static let release = "visorPage.release()"

  public static func move(_ reach: VimReach, seconds: Double) -> String {
    "visorPage.move(\(arguments(reach)), \(seconds * 1000))"
  }

  public static func glide(_ reach: VimReach, rampUp: Double, easeOut: Double) -> String {
    "visorPage.glide(\(arguments(reach)), \(rampUp * 1000), \(easeOut * 1000))"
  }

  private static func arguments(_ reach: VimReach) -> String {
    switch reach {
    case .points(let points): "{ points: \(points) }"
    case .screens(let screens): "{ screens: \(screens) }"
    case .start: "{ edge: 'start' }"
    case .end: "{ edge: 'end' }"
    }
  }

  public static let source = """
    (() => {
      if (self.visorPage) return self.visorPage.report(true);

      const plainInputs = new Set([
        'button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit',
      ]);
      const typedRoles = new Set(['application', 'combobox', 'listbox', 'searchbox', 'spinbutton', 'textbox']);
      const frames = new Set(['embed', 'fencedframe', 'frame', 'iframe', 'object']);

      const scrolls = (el) => {
        if (!el || el.scrollHeight <= el.clientHeight + 1) return false;
        const doc = el.ownerDocument;
        const style = (at) => doc.defaultView.getComputedStyle(at).overflowY;
        if (el === doc.scrollingElement) {
          return ![doc.documentElement, doc.body].some((at) => at && /hidden|clip/.test(style(at)));
        }
        return /auto|scroll|overlay/.test(style(el));
      };

      const focused = (doc) => {
        let at = doc.activeElement;
        while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
        return at;
      };

      const inner = (el) => {
        try { return el.contentDocument ?? null; } catch { return null; }
      };

      const typing = (doc) => {
        if (doc.designMode === 'on') return true;
        const at = focused(doc);
        if (!at) return false;
        if (at.isContentEditable) return true;
        if (at === doc.body || at === doc.documentElement) return false;
        const tag = at.localName;
        if (frames.has(tag)) return inner(at) ? typing(inner(at)) : true;
        if (tag === 'input') return !plainInputs.has(at.type);
        if (tag === 'textarea' || tag === 'select') return true;
        if (typedRoles.has(at.getAttribute('role'))) return true;
        if (at.shadowRoot) return false;
        // A host that keeps its shadow tree closed looks focused itself, whatever has the focus inside.
        return tag.includes('-') || (!at.hasAttribute('tabindex') && at.tabIndex < 0 && !scrolls(at));
      };

      const topDocument = () => {
        try { return top.document; } catch { return null; }
      };

      const report = (settled = false, unusedEscape = false) => {
        const doc = topDocument();
        if (!doc) return;
        const now = typing(doc);
        if (now === top.visorPage?.told && !settled) return;
        if (top.visorPage) top.visorPage.told = now;
        top.\(binding)?.(JSON.stringify({ typing: now, settled, unusedEscape }));
      };

      const later = () => setTimeout(report, 0);
      const climb = (el) => {
        for (let at = el; at; at = at.parentElement ?? at.getRootNode().host) if (scrolls(at)) return at;
        return null;
      };

      const seen = (el) => {
        const box = el.getBoundingClientRect();
        const view = el.ownerDocument.defaultView;
        const wide = Math.min(box.right, view.innerWidth) - Math.max(box.left, 0);
        const tall = Math.min(box.bottom, view.innerHeight) - Math.max(box.top, 0);
        return wide > 0 && tall > 0 ? wide * tall : 0;
      };

      const used = (event) => {
        if (!event.isTrusted) return;
        page.stop();
        const el = climb(event.composedPath()[0]) ?? climb(self.document.scrollingElement);
        try { if (el) top.visorPage.used = el; } catch {}
      };

      const surface = (doc) => {
        const recent = page.used;
        if (recent?.isConnected && scrolls(recent) && (recent === recent.ownerDocument.scrollingElement || seen(recent))) {
          return recent;
        }
        if (scrolls(doc.scrollingElement)) return doc.scrollingElement;
        const view = doc.defaultView;
        const middle = doc.elementFromPoint(view.innerWidth / 2, view.innerHeight / 2);
        const framed = middle && frames.has(middle.localName) && inner(middle);
        const near = framed ? surface(framed) : climb(middle);
        if (near) return near;
        let best = null;
        let most = 0;
        for (const el of doc.querySelectorAll('*')) {
          if (el.scrollHeight <= el.clientHeight + 1) continue;
          const area = seen(el);
          if (area > most && scrolls(el)) [best, most] = [el, area];
        }
        return best;
      };

      const range = (el) => {
        const most = el.scrollHeight - el.clientHeight;
        // A reversed column counts its scroll offsets down from zero.
        const reversed = getComputedStyle(el).flexDirection === 'column-reverse';
        return reversed ? [-most, 0] : [0, most];
      };
      const place = (el, y) => el.scrollTo({ top: y, behavior: 'instant' });
      const clamp = (y, [low, high]) => Math.min(Math.max(y, low), high);
      const distance = (el, { points = 0, screens = 0 }) => points + screens * el.clientHeight;

      let run = 0;
      let moving = null;
      let releasedAt = null;

      const page = {
        used: null,
        told: null,
        report,
        stop() {
          cancelAnimationFrame(run);
          moving = null;
          releasedAt = null;
        },
        move(by, ms) {
          const el = surface(document);
          if (!el) return;
          const limits = range(el);
          const from = moving?.el === el ? moving.to : el.scrollTop;
          const to = by.edge ? limits[by.edge === 'start' ? 0 : 1] : clamp(from + distance(el, by), limits);
          page.stop();
          if (!ms) return place(el, to);
          moving = { el, to };
          const start = el.scrollTop;
          let began;
          const step = (now) => {
            began ??= now - 8;
            const t = Math.min(1, (now - began) / ms);
            place(el, start + (to - start) * (1 - (1 - t) ** 3));
            if (t < 1) run = requestAnimationFrame(step); else moving = null;
          };
          run = requestAnimationFrame(step);
        },
        glide(perSecond, rampUp, easeOut) {
          const el = surface(document);
          if (!el) return;
          page.stop();
          let y = el.scrollTop;
          let began;
          let before;
          const step = (now) => {
            began ??= now;
            const ramp = Math.min(1, (now - began) / rampUp);
            let factor = ramp * ramp * (3 - 2 * ramp);
            if (releasedAt !== null) {
              const left = 1 - (now - releasedAt) / easeOut;
              if (left <= 0) return page.stop();
              factor *= Math.min(1, left * left);
            }
            y = clamp(y + distance(el, perSecond) * factor * ((now - (before ?? now)) / 1000), range(el));
            before = now;
            place(el, y);
            run = requestAnimationFrame(step);
          };
          run = requestAnimationFrame(step);
        },
        release() { releasedAt ??= performance.now(); },
        leave() {
          const doc = topDocument();
          if (!doc || !typing(doc)) return;
          let at = focused(doc);
          while (at && frames.has(at.localName) && inner(at)) {
            const within = focused(inner(at));
            if (!within || within === inner(at).body) break;
            at = within;
          }
          at?.blur();
          doc.activeElement?.blur();
          report(true);
        },
      };

      self.visorPage = page;

      const listen = (name, heard) => addEventListener(name, heard, { capture: true, passive: true });
      listen('focusin', () => report());
      listen('selectionchange', () => report());
      for (const name of ['focusout', 'focus', 'blur', 'pageshow']) listen(name, later);
      for (const name of ['wheel', 'mousedown']) listen(name, used);
      listen('keydown', (event) => {
        if (event.isTrusted) setTimeout(() => report(true, event.key === 'Escape' && !event.defaultPrevented), 0);
      });
      report(true);
    })();
    """
}
