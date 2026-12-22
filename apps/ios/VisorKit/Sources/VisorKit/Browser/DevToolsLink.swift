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
  /// It connects before it loads extensions, which ask for the tab's id as they load.
  public static func script(tab: Int?) -> String {
    """
    (() => {
      const send = window.\(binding);
      const pending = new Map();
      let nextId = 1e9;
      let socket;
      let session;
      let place;
      let overlay = false;

      const ask = (method, params = {}) => new Promise((answer) => {
        const id = nextId++;
        pending.set(id, answer);
        send(JSON.stringify({ id, method, params, sessionId: session }));
      });

      const reveal = async () => {
        if (!place || !overlay) return;
        const { x, y } = place;
        place = undefined;
        const { cssVisualViewport: view } = await ask('Page.getLayoutMetrics');
        const zoom = view.zoom || 1;
        const { backendNodeId } = await ask('DOM.getNodeForLocation', {
          x: Math.round(x / zoom + view.pageX), y: Math.round(y / zoom + view.pageY),
        });
        const params = { backendNodeId };
        if (backendNodeId) socket.deliver({ method: 'Overlay.inspectNodeRequested', params });
      };

      class LinkedSocket {
        constructor() {
          socket = this;
          overlay = false;
          send('session');
          window.InspectorFrontendAPI.setInspectedTabId(\(tab.map(String.init) ?? "undefined"));
        }

        send(text) {
          const message = JSON.parse(text);
          send(JSON.stringify({ ...message, sessionId: message.sessionId ?? session }));
          if (message.method === 'Overlay.enable' && !message.sessionId) {
            overlay = true;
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
