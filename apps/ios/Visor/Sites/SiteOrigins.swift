import Foundation
import WebKit

/// Moves a page's calls to another of Visor's sites, like a client's to its API, from the address the
/// site knows it by on Visor's computer to its mirror. That address names a computer the phone isn't,
/// often over plain http, which an https mirror's page may not call.
enum SiteOrigins {
  #if DEBUG
    static let rewriteHandler = "visorSiteRewrite"
  #endif

  /// The script for every frame of a page on one of the mirrors `origins` names, each mirror's origin
  /// by the local origins of its site, as Visor's site list gives them.
  static func script(_ origins: [String: String]) -> WKUserScript {
    let map =
      (try? JSONSerialization.data(withJSONObject: origins, options: [.sortedKeys]))
      .flatMap { String(data: $0, encoding: .utf8) } ?? "{}"

    #if DEBUG
      let post = "window.webkit.messageHandlers.\(rewriteHandler).postMessage"
      let log = "(from, to) => \(post)(from.origin + from.pathname + ' -> ' + to.origin)"
    #else
      let log = "() => {}"
    #endif

    return WKUserScript(
      source: """
        (() => {
          const origins = \(map);
          if (!Object.values(origins).includes(location.origin)) return;
          const log = \(log);
          const moved = (address) => {
            let url;
            try { url = new URL(String(address), document.baseURI); } catch { return undefined; }
            const socket = url.protocol === 'ws:' || url.protocol === 'wss:';
            const scheme = socket ? url.protocol.replace('ws', 'http') : url.protocol;
            const mirror = origins[scheme + '//' + url.host];
            if (!mirror) return undefined;
            const to = new URL(mirror);
            const from = new URL(url.href);
            url.protocol = socket ? to.protocol.replace('http', 'ws') : to.protocol;
            url.host = to.host;
            log(from, url);
            return url.href;
          };

          // A mirror only answers a device signed in to it, by a cookie a cross-origin call carries
          // only with credentials.
          const fetch = window.fetch;
          window.fetch = function (input, init) {
            const to = moved(input instanceof Request ? input.url : input);
            if (!to) return fetch.call(this, input, init);
            return fetch.call(this, input instanceof Request ? new Request(to, input) : to, { ...init, credentials: 'include' });
          };

          const calls = new WeakSet();
          const { open, send } = XMLHttpRequest.prototype;
          XMLHttpRequest.prototype.open = function (method, address, ...rest) {
            const to = moved(address);
            if (to) calls.add(this); else calls.delete(this);
            return open.call(this, method, to ?? address, ...rest);
          };
          XMLHttpRequest.prototype.send = function (...body) {
            if (calls.has(this)) this.withCredentials = true;
            return send.apply(this, body);
          };

          window.WebSocket = new Proxy(window.WebSocket, {
            construct: (Socket, [address, ...rest]) => new Socket(moved(address) ?? address, ...rest),
          });
          window.EventSource = new Proxy(window.EventSource, {
            construct: (Source, [address, init]) => {
              const to = moved(address);
              return to ? new Source(to, { ...init, withCredentials: true }) : new Source(address, init);
            },
          });

          document.addEventListener('submit', (event) => {
            const submitter = event.submitter;
            if (submitter?.hasAttribute('formaction')) {
              const to = moved(submitter.formAction);
              if (to) submitter.formAction = to;
            }
            const to = moved(event.target.action);
            if (to) event.target.action = to;
          }, true);
          document.addEventListener('click', (event) => {
            const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
            const to = link && moved(link.href);
            if (to) link.href = to;
          }, true);
        })();
        """, injectionTime: .atDocumentStart, forMainFrameOnly: false)
  }
}
