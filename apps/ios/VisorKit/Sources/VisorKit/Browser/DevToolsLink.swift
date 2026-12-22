import Foundation

// oxlint-disable-next-line visor/comments -- Chromium's front end only talks to a page over a WebSocket or its own window
/// Chromium's developer tools front end, loaded as a page of its own. It opens a WebSocket to the page it inspects,
/// which this script answers in its place: what the tools send goes out through a binding, and what the page answers
/// comes back through `receive`.
public enum DevToolsLink {
  public static let page = "devtools://devtools/bundled/devtools_app.html?ws=visor"
  public static let binding = "visorTools"

  public enum Asked: Equatable {
    case session
    case page(URL)
    case message(String)

    public init?(_ payload: String) {
      if payload == "session" {
        self = .session
      } else if payload.hasPrefix("{") {
        self = .message(payload)
      } else if let url = URL(string: payload), ["http", "https"].contains(url.scheme) {
        self = .page(url)
      } else {
        return nil
      }
    }
  }

  public static func attach(_ session: String) throws -> String { try call("attach", session) }

  public static func receive(_ message: String) throws -> String { try call("receive", message) }

  public static func inspect(_ element: CGPoint) -> String {
    "visorLink.inspect(\(Int(element.x)), \(Int(element.y)))"
  }

  private static func call(_ name: String, _ text: String) throws -> String {
    "visorLink.\(name)(\(String(decoding: try JSONEncoder().encode(text), as: UTF8.self)))"
  }

  // oxlint-disable-next-line visor/comments -- how the DevTools protocol finds and reveals an element
  /// The front end reveals an element when the page says it was picked, once its overlay is on. Places arrive in the
  /// view's points, and `DOM.getNodeForLocation` takes them in the document's CSS pixels.
  /// A frame from another site is a target of its own, which the front end attaches to: the page's own session finds
  /// only its `<iframe>`, so the frame's session is asked next, once its overlay is on too.
  private static let revealing = """
      let place;
      const frames = new Map();
      const overlays = new Set();

      const ask = (method, params, to) => new Promise((answer) => {
        const id = nextId++;
        pending.set(id, answer);
        send(JSON.stringify({ id, method, params, sessionId: to }));
      });

      const within = ({ content: [x0, y0, x1, y1, , , x3, y3], border, width, height }, x, y) => {
        const [across, up, over, down] = [x1 - x0, y1 - y0, x3 - x0, y3 - y0];
        const area = across * down - up * over;
        const right = ((x - x0) * down - (y - y0) * over) / area;
        const below = ((y - y0) * across - (x - x0) * up) / area;
        if (!(right >= 0 && right < 1 && below >= 0 && below < 1)) return null;
        const wide = Math.hypot(across, up) / Math.hypot(border[2] - border[0], border[3] - border[1]);
        const tall = Math.hypot(over, down) / Math.hypot(border[6] - border[0], border[7] - border[1]);
        return { x: right * wide * width, y: below * tall * height };
      };

      const reveal = async () => {
        const to = place?.frame ? frames.get(place.frame) : session;
        if (!place || !overlays.has(to)) return;
        let { x, y, frame } = place;
        place = undefined;
        const { cssVisualViewport: view } = await ask('Page.getLayoutMetrics', {}, to);
        if (!frame) [x, y] = [x / (view.zoom || 1), y / (view.zoom || 1)];
        const { backendNodeId } = await ask('DOM.getNodeForLocation', {
          x: Math.round(x + view.pageX), y: Math.round(y + view.pageY),
        }, to);
        if (!backendNodeId) return;
        const { node } = await ask('DOM.describeNode', { backendNodeId }, to);
        if (node?.frameId) {
          const { model } = await ask('DOM.getBoxModel', { backendNodeId }, to);
          const inner = model && within(model, x, y);
          if (inner) {
            place ??= { ...inner, frame: node.frameId };
            return reveal();
          }
        }
        socket.deliver({
          method: 'Overlay.inspectNodeRequested', params: { backendNodeId },
          sessionId: to === session ? undefined : to,
        });
      };
    """

  // oxlint-disable-next-line visor/comments -- the order the front end starts in
  /// It connects before it loads extensions, which ask for the tab's id as they load.
  public static func script(tab: Int?) -> String {
    """
    (() => {
      const send = window.\(binding);
      const pending = new Map();
      let nextId = 1e9;
      let socket;
      let session;
    \(revealing)

      class LinkedSocket {
        constructor() {
          socket = this;
          frames.clear();
          overlays.clear();
          send('session');
          window.InspectorFrontendAPI.setInspectedTabId(\(tab.map(String.init) ?? "undefined"));
        }

        send(text) {
          const message = JSON.parse(text);
          const to = message.sessionId ?? session;
          send(JSON.stringify({ ...message, sessionId: to }));
          if (message.method === 'Overlay.enable') {
            overlays.add(to);
            reveal();
          }
        }

        deliver(message) { this.onmessage?.({ data: JSON.stringify(message) }); }

        close() {}
      }

      window.visorLink = {
        attach(id) {
          session = id;
          socket?.onopen?.();
        },
        receive(text) {
          const message = JSON.parse(text);
          if (pending.has(message.id)) {
            pending.get(message.id)(message.result ?? { cssVisualViewport: { pageX: 0, pageY: 0 } });
            pending.delete(message.id);
            return;
          }
          if (message.method === 'Target.attachedToTarget') {
            frames.set(message.params.targetInfo.targetId, message.params.sessionId);
          }
          if (message.sessionId === session) delete message.sessionId;
          socket.deliver(message);
        },
        inspect(x, y) {
          place = { x, y };
          reveal();
        },
      };

      window.WebSocket = LinkedSocket;
      document.addEventListener('DOMContentLoaded', () => {
        window.InspectorFrontendHost.openInNewTab = (url) => send(url);
      });
    })();
    """
  }
}
