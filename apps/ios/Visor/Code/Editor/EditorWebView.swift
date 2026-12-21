import SwiftUI
import UIKit
import VisorKit
import WebKit

struct EditorWebView: UIViewRepresentable {
  let url: URL
  let client: VisorClient
  let editor: EditorBridge

  func makeCoordinator() -> Coordinator { Coordinator(server: client.server, editor: editor) }

  func makeUIView(context: Context) -> EditorWKWebView {
    let web = EditorWKWebView(frame: .zero, configuration: context.coordinator.configuration())

    web.isOpaque = false
    web.backgroundColor = .clear
    web.scrollView.backgroundColor = .clear
    web.navigationDelegate = context.coordinator
    web.editor = editor
    #if DEBUG
      web.isInspectable = true
    #endif
    editor.load(url, in: web, client: client)

    return web
  }

  func updateUIView(_ web: EditorWKWebView, context: Context) {}

  static func dismantleUIView(_ web: EditorWKWebView, coordinator: Coordinator) {
    coordinator.release(web)
  }
}

final class EditorWKWebView: WKWebView {
  weak var editor: EditorBridge?

  override func buildMenu(with builder: any UIMenuBuilder) {
    super.buildMenu(with: builder)

    guard builder.system == .context, let menu = editor?.menu, !menu.isEmpty else { return }

    let actions = menu.map { command in
      UIAction(title: command.title, image: UIImage(systemName: command.symbol)) { [weak self] _ in
        self?.editor?.run(command)
      }
    }

    builder.insertSibling(UIMenu(title: "Visor", options: .displayInline, children: actions), beforeMenu: .standardEdit)
  }
}
