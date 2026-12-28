// oxlint-disable-next-line visor/comments -- an isolated world has the page's document but its own globals and prototypes
/// Runs in a world of its own around an inline page, with `app` as where it posts what the page's owner does.
public enum InlineArtifactScript {
  // oxlint-disable-next-line visor/comments -- WebKit follows a right-click or a Ctrl-click with a trusted auxclick or click
  /// A page can stop the menu of a right-click or a Ctrl-click, and neither asks for the link to open.
  public static var reports: String {
    """
    addEventListener('message', ({ data }) => {
      const { height, wide, leave } = data?.\(InlineArtifactRules.shared.message) ?? {};
      if (typeof height === 'number') app.postMessage({ height, wide: wide === true });
      if (leave === true) app.postMessage({ leave });
    });
    for (const [name, button] of [['click', 0], ['auxclick', 1]]) {
      addEventListener(name, (event) => {
        if (!event.isTrusted || event.button !== button || event.ctrlKey) return;
        const link = event.composedPath().find((at) => at instanceof Element && at.matches('a, area') && at.href);
        const url = link && URL.parse(link.href.baseVal ?? link.href, document.baseURI);
        if (url) app.postMessage({ link: url.href });
      }, true);
    }
    """
  }

  // oxlint-disable-next-line visor/comments -- WebKit sends no focusout when a focused element is removed
  /// An element the page removes loses the focus without an event, so a click or a key says where it is once the page
  /// has answered it.
  public static let focusAndWheel = """
    const focus = () => {
      const at = document.activeElement;
      const none = [null, document.body, document.documentElement].includes(at);
      app.postMessage({ focused: !none || at?.isContentEditable === true });
    };
    focus();
    for (const name of ['focusin', 'focusout', 'click', 'keydown']) addEventListener(name, () => setTimeout(focus, 0), true);

    let box;
    const scrolls = (at) => at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY);
    const room = () => app.postMessage({
      up: Boolean(box) && box.scrollTop > 0,
      down: Boolean(box) && box.scrollTop + box.clientHeight < box.scrollHeight - 1,
    });
    room();
    addEventListener('pointerover', ({ target }) => {
      box = target;
      while (box && !scrolls(box)) box = box.parentElement;
      room();
    }, true);
    addEventListener('scroll', ({ target }) => { if (target === box) room(); }, true);
    """
}
