import AppKit
import Observation
import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI can keep several hosts of one tab alive, and AppKit lets a view have one superview
/// The one place that decides where a tab's page is drawn. SwiftUI keeps several hosts of the same tab alive at once,
/// such as the Browser place's page in a pane and in a hidden tab or a leaving layout, and the page view can sit in
/// only one of them, so it goes to the host shown most recently and comes back to another shown host when that one
/// is hidden, has no room, leaves its window or goes away.
final class BrowserPageHosts {
  let page: NSView
  let keys: BrowserPageKeys?
  var draws: (() async -> Void)?
  var paced = false {
    didSet { if !paced { fit() } }
  }
  private var drawing = false
  private var hosts: [Held] = []
  private var waiting: ((NSWindow?) -> Void)?

  private struct Held {
    weak var host: BrowserTabHost?
  }

  init(keys: BrowserPageKeys? = nil) {
    self.keys = keys
    page = NSView(frame: NSRect(x: 0, y: 0, width: 1024, height: 768))
    page.wantsLayer = true
  }

  fileprivate func shown(_ host: BrowserTabHost) {
    hosts.removeAll { $0.host == nil || $0.host === host }
    hosts.append(Held(host: host))
    settle()
  }

  fileprivate func gone(_ host: BrowserTabHost) {
    hosts.removeAll { $0.host == nil || $0.host === host }
    settle()
  }

  fileprivate func settle() {
    defer { for held in hosts { held.host?.place.follow() } }

    guard let host = hosts.last(where: { $0.host?.showing == true })?.host, page.superview !== host else { return }

    page.removeFromSuperview()
    page.frame = host.bounds
    host.addSubview(page)

    if let act = waiting {
      waiting = nil
      act(page.window)
    }
  }

  // oxlint-disable-next-line visor/comments -- Chromium lays a page out in another process, and sizes sent faster than it draws pile up
  /// Gives the page the size of its host. While a divider is dragged the next size waits until the page has drawn
  /// the last one.
  fileprivate func fit() {
    guard let host = page.superview, page.frame != host.bounds, !(paced && drawing) else { return }

    page.frame = host.bounds

    guard paced, let draws else { return }

    drawing = true

    Task { [weak self] in
      await draws()
      self?.drawing = false
      self?.fit()
    }
  }

  func whenShown(_ act: @escaping (NSWindow?) -> Void) {
    if page.window == nil { waiting = act } else { act(page.window) }
  }
}

@Observable
private final class BrowserTabPlace {
  private(set) var elsewhere = false
  @ObservationIgnored fileprivate weak var host: BrowserTabHost?

  func bringHere() {
    if let host { host.hosts.shown(host) }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI drops a state change made while AppKit lays its views out
  fileprivate func follow() {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }

      let next = host.map { $0.showing && $0.hosts.page.superview !== $0 } ?? false

      if elsewhere != next { elsewhere = next }
    }
  }
}

final class BrowserTabHost: NSView {
  fileprivate let hosts: BrowserPageHosts
  fileprivate let place: BrowserTabPlace
  fileprivate private(set) var showing = false
  private weak var held: NSView?
  private var watch: NSKeyValueObservation?

  var keys: BrowserPageKeys? { hosts.keys }

  static func pages(in view: NSView) -> [BrowserPageHosts] {
    if view.isHidden { return [] }

    if let host = view as? BrowserTabHost { return host.showing ? [host.hosts] : [] }

    return view.subviews.flatMap(pages)
  }

  fileprivate init(hosts: BrowserPageHosts, place: BrowserTabPlace) {
    self.hosts = hosts
    self.place = place
    super.init(frame: .zero)
    place.host = self

    // oxlint-disable-next-line visor/comments -- SwiftUI's clip shape does not reach into an AppKit view
    // SwiftUI's clip shape stops at an AppKit view, so the page's own layers are rounded here.
    wantsLayer = true
    layer?.cornerRadius = PaneLook.radius
    layer?.cornerCurve = .continuous
    layer?.masksToBounds = true
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    follow()
    watch = window?.observe(\.firstResponder, options: .initial) { [weak self] window, _ in
      MainActor.assumeIsolated { self?.keepKeys(in: window) }
    }
  }

  override func viewDidUnhide() {
    super.viewDidUnhide()
    follow()
  }

  override func viewDidHide() {
    super.viewDidHide()
    follow()
  }

  override func layout() {
    super.layout()
    follow()

    if hosts.page.superview === self { hosts.fit() }
  }

  // oxlint-disable-next-line visor/comments -- Chromium draws each new document in a view of its own, and AppKit gives a removed view's keys to the window
  /// Hands the keys on to the page's next view when the one that had them goes.
  private func keepKeys(in window: NSWindow) {
    if let view = window.firstResponder as? NSView, view.isDescendant(of: hosts.page) {
      held = view
    } else if window.firstResponder === window, let last = held {
      held = nil

      DispatchQueue.main.async { [weak self, weak last, weak window] in
        guard let self, showing, let window, window.firstResponder === window,
          last?.window == nil || last?.isHiddenOrHasHiddenAncestor == true
        else { return }

        BrowserFocus.follow(hosts, in: window)
      }
    } else {
      held = nil
    }
  }

  private func follow() {
    let now = window != nil && !isHiddenOrHasHiddenAncestor && !bounds.isEmpty

    guard now != showing else { return }

    showing = now

    if now { hosts.shown(self) } else { hosts.settle() }
  }
}

struct BrowserTabView: View {
  let hosts: BrowserPageHosts
  @State private var place = BrowserTabPlace()

  var body: some View {
    BrowserTabHostView(hosts: hosts, place: place)
      .overlay {
        if place.elsewhere {
          ContentUnavailableView {
            Label("This tab is showing in another pane", systemImage: "rectangle.split.2x1")
          } actions: {
            Button("Show it here") { place.bringHere() }.buttonStyle(BoardButtonStyle())
          }
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(Palette.bg)
        }
      }
  }
}

private struct BrowserTabHostView: NSViewRepresentable {
  let hosts: BrowserPageHosts
  let place: BrowserTabPlace

  func makeNSView(context: Context) -> BrowserTabHost { BrowserTabHost(hosts: hosts, place: place) }

  func updateNSView(_ host: BrowserTabHost, context: Context) {}

  static func dismantleNSView(_ host: BrowserTabHost, coordinator: ()) { host.hosts.gone(host) }
}
