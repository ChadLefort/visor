import AppKit
import SwiftUI
import VisorKit
import WebKit

// oxlint-disable-next-line visor/comments -- SwiftUI keeps a leaving view's NSView in its window until its transition ends
/// Which of a session's boxes shows its web view: the newest one in a window, so an older box still leaving in a
/// transition never takes the web view back from a newer one.
final class EditorPlacement {
  private struct WeakBox {
    weak var box: EditorBox?
  }

  private var boxes: [WeakBox] = []

  func add(_ box: EditorBox) {
    boxes.removeAll { $0.box == nil }

    if !boxes.contains(where: { $0.box === box }) { boxes.append(WeakBox(box: box)) }
  }

  func remove(_ box: EditorBox, holding web: CodeEditorWebView?) -> Bool {
    boxes.removeAll { $0.box == nil || $0.box === box }

    guard let web, web.superview === box else { return false }

    web.removeFromSuperview()

    return true
  }

  func place(_ web: CodeEditorWebView, trigger: String, requester: EditorBox?) -> Bool {
    boxes.removeAll { $0.box == nil }

    guard let target = boxes.last(where: { $0.box?.window != nil })?.box else {
      if let requester, web.superview !== requester {
        CodeLog.info(
          "decline \(requester.label) trigger=\(trigger) \(web.label) reason=no-box-in-window \(web.whereabouts)")
      }

      return false
    }

    if web.superview === target {
      if let requester, requester !== target {
        let reason = requester.window == nil ? "no-window" : "older-box"

        CodeLog.info(
          "decline \(requester.label) trigger=\(trigger) \(web.label) heldBy=\(target.label) reason=\(reason)")
      }

      return false
    }

    CodeLog.info("claim \(target.label) trigger=\(trigger) \(web.label) from \(web.whereabouts)")
    target.attach(web)

    return true
  }
}

struct CodeWebView: NSViewRepresentable {
  let session: CodeSession
  let url: URL
  let client: VisorClient
  let editor: EditorBridge
  let leave: @MainActor (URL) -> Void

  func makeNSView(context: Context) -> EditorBox {
    _ = session.webView(
      url: url, client: client, editor: editor, environment: context.environment, leave: leave)
    let box = EditorBox(session: session)

    session.registerBox(box, reason: "make")

    return box
  }

  func updateNSView(_ box: EditorBox, context: Context) {
    let web = session.webView(
      url: url, client: client, editor: editor, environment: context.environment, leave: leave)

    box.session = session
    session.registerBox(box, reason: "update")
    session.updateWebView(web, environment: context.environment, editor: editor)
  }

  static func dismantleNSView(_ box: EditorBox, coordinator: ()) {
    box.session?.unregisterBox(box)
  }
}

final class EditorBox: NSView {
  private static var nextID = 0
  let label: String
  weak var session: CodeSession?

  init(session: CodeSession) {
    Self.nextID += 1
    self.label = "box#\(Self.nextID)"
    self.session = session
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    let win = window.map { "win#\($0.windowNumber)" } ?? "none"
    CodeLog.info("box window \(label) win=\(win)")
    session?.boxMovedToWindow(self)
  }

  func attach(_ web: WKWebView) {
    for view in subviews where view !== web { view.removeFromSuperview() }

    guard web.superview !== self else { return }

    web.removeFromSuperview()
    web.translatesAutoresizingMaskIntoConstraints = false
    addSubview(web)
    NSLayoutConstraint.activate([
      web.leadingAnchor.constraint(equalTo: leadingAnchor),
      web.trailingAnchor.constraint(equalTo: trailingAnchor),
      web.topAnchor.constraint(equalTo: topAnchor),
      web.bottomAnchor.constraint(equalTo: bottomAnchor),
    ])
  }
}
