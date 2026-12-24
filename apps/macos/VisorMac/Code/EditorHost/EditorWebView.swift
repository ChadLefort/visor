import AppKit
import SwiftUI
import VisorKit
import WebKit

struct EditorWebView: NSViewRepresentable {
  let url: URL
  let client: VisorClient
  let editor: EditorBridge

  func makeCoordinator() -> Coordinator { Coordinator(server: client.server, editor: editor) }

  func makeNSView(context: Context) -> WKWebView {
    let configuration = context.coordinator.configuration()

    EditorWindowLook.install(context.environment, in: configuration)

    let web = DiffWebView(frame: .zero, configuration: configuration)

    web.editor = editor
    web.navigationDelegate = context.coordinator
    EditorWindowLook.clear(web)
    #if DEBUG
      web.isInspectable = true
    #endif
    editor.load(url, in: web, client: client)

    return web
  }

  func updateNSView(_ web: WKWebView, context: Context) {
    EditorWindowLook.apply(context.environment, to: web)
  }

  static func dismantleNSView(_ web: WKWebView, coordinator: Coordinator) {
    coordinator.release(web)
  }
}
