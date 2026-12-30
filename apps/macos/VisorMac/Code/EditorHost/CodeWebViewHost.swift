import AppKit
import SwiftUI
import VisorKit
import WebKit

final class CodeEditorWebView: WKWebView {
  override func draggingEntered(_ sender: any NSDraggingInfo) -> NSDragOperation {
    PaneDrag.shared.lifted == nil ? super.draggingEntered(sender) : []
  }

  override func draggingUpdated(_ sender: any NSDraggingInfo) -> NSDragOperation {
    PaneDrag.shared.lifted == nil ? super.draggingUpdated(sender) : []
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
  }

  func apply(environment: EnvironmentValues, focus: Bool) {
    self.environment = environment
    EditorWindowLook.apply(environment, to: web)

    guard focus, !focused else { return }

    // oxlint-disable-next-line visor/comments -- AppKit still sees the page as hidden during the SwiftUI update that shows it
    Task { [weak self] in self?.takeFreeFocus() }
  }

  private func takeFreeFocus() {
    guard !focused, web.takesClicks, web.window?.firstResponder === web.window else { return }

    focused = true
    web.needsLayout = true
    web.needsDisplay = true
    takeFocus()
  }

  func takeFocus() {
    web.window?.makeFirstResponder(web)
  }

  func teardown() {
    watching.removeAll()
    web.removeFromSuperview()
    navigation.release(web)
    ExternalEditorHost.remove(from: web.configuration.userContentController)
  }
}
