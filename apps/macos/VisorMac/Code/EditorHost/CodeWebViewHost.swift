import AppKit
import SwiftUI
import VisorKit
import WebKit

final class CodeEditorWebView: WKWebView {
  private static var nextID = 0
  let label: String

  override init(frame: CGRect, configuration: WKWebViewConfiguration) {
    Self.nextID += 1
    self.label = "web#\(Self.nextID)"
    super.init(frame: frame, configuration: configuration)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func draggingEntered(_ sender: any NSDraggingInfo) -> NSDragOperation {
    PaneDrag.shared.lifted == nil ? super.draggingEntered(sender) : []
  }

  override func draggingUpdated(_ sender: any NSDraggingInfo) -> NSDragOperation {
    PaneDrag.shared.lifted == nil ? super.draggingUpdated(sender) : []
  }

  override func viewDidMoveToSuperview() {
    super.viewDidMoveToSuperview()
    logLocation("superview")
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    logLocation("window")
  }

  var whereabouts: String {
    let box = (superview as? EditorBox)?.label ?? superview.map { String(describing: type(of: $0)) } ?? "none"
    let win = window.map { "win#\($0.windowNumber)" } ?? "none"
    let visible = window.map { String($0.occlusionState.contains(.visible)) } ?? "none"

    return "box=\(box) win=\(win) winVis=\(visible)"
  }

  private func logLocation(_ event: String) {
    CodeLog.info("web moved (\(event)) \(label) \(whereabouts)")
  }
}

final class CodeWebViewHost {
  let web: CodeEditorWebView
  let origin: URL
  let editor: EditorBridge
  let client: VisorClient
  let navigation: EditorWebView.Coordinator
  let external: ExternalEditorHost
  var leave: @MainActor (URL) -> Void
  private var environment: EnvironmentValues
  private var watching: [NSKeyValueObservation] = []
  private var focused = false

  init(
    url: URL, client: VisorClient, editor: EditorBridge, environment: EnvironmentValues,
    leave: @escaping @MainActor (URL) -> Void, loading: @escaping @MainActor (Bool) -> Void
  ) {
    self.origin = client.server.origin
    self.editor = editor
    self.client = client
    self.leave = leave
    self.environment = environment
    self.navigation = EditorWebView.Coordinator(server: client.server, editor: editor)
    editor.appKey = { KeyMonitor.shared.run($0) }
    self.external = ExternalEditorHost(client: client)

    let configuration = navigation.configuration()

    external.install(in: configuration.userContentController)
    EditorWindowLook.install(environment, in: configuration)

    let web = CodeEditorWebView(frame: .zero, configuration: configuration)

    web.navigationDelegate = navigation
    EditorWindowLook.clear(web)
    #if DEBUG
      web.isInspectable = true
      CodeFaults.watch(web)
    #endif
    self.web = web

    watching = [
      web.observe(\.url) { [weak self] web, _ in
        MainActor.assumeIsolated {
          guard let self, let page = web.url, page.sameOrigin(as: self.origin), page.path() != "/code" else { return }

          self.leave(page)
          web.goBack()
        }
      },
      web.observe(\.isLoading) { [weak self] web, _ in
        MainActor.assumeIsolated {
          if let self, !web.isLoading {
            EditorWindowLook.reapply(self.environment, to: web)
          }

          loading(web.isLoading)
        }
      },
    ]
    editor.load(url, in: web, client: client)
  }

  func matches(origin: URL, editor: EditorBridge) -> Bool {
    self.origin == origin && self.editor === editor
  }

  func reload(directory: String, file: String?, editor: EditorBridge) {
    guard let url = CodeSession.page(client, directory: directory, file: file) else { return }

    editor.load(url, in: web, client: client)
  }

  func movedIntoBox() {
    focused = false
    CodeLog.info("editor moved into a pane, ready \(editor.ready)")

    Task {
      try? await Task.sleep(for: .milliseconds(500))
      describe(reason: "reattached", activePath: editor.active)
    }
  }

  // oxlint-disable-next-line visor/comments -- WebKit stops drawing a page whose window AppKit reports as covered
  /// Logs what the page draws, never its text, and whether AppKit counts the window as visible.
  func describe(reason: String, activePath: String?) {
    let script = """
      const editor = document.querySelector('.cm-editor')?.getBoundingClientRect();
      const urlFile = new URLSearchParams(location.search).get('file') || 'none';
      return [
        'vis=' + document.visibilityState,
        'rect=' + (editor ? Math.round(editor.width) + 'x' + Math.round(editor.height) : 'none'),
        'lines=' + document.querySelectorAll('.cm-line').length,
        'urlFile=' + urlFile
      ].join(' ');
      """
    let place = "\(web.label) \(web.whereabouts)"
    let active = activePath ?? "none"

    web.callAsyncJavaScript(script, in: nil, in: .page) { result in
      let page = (try? result.get()) as? String ?? "no answer"

      CodeLog.notice("page [\(reason)] \(place) active=\(active) \(page)")
    }
  }

  func apply(environment: EnvironmentValues, focus: Bool) {
    self.environment = environment
    EditorWindowLook.apply(environment, to: web)

    guard focus, !focused else { return }

    focused = true
    web.needsLayout = true
    web.needsDisplay = true
    takeFocus()
  }

  func takeFocus() {
    web.window?.makeFirstResponder(web)
  }

  #if DEBUG
    var dumped: String {
      let frame = "\(Int(web.frame.width))x\(Int(web.frame.height))"

      return "\(web.label) \(web.whereabouts) frame=\(frame) loading=\(web.isLoading) \(web.cover)"
    }
  #endif

  func teardown() {
    watching.removeAll()
    web.removeFromSuperview()
    navigation.release(web)
    ExternalEditorHost.remove(from: web.configuration.userContentController)
  }
}
