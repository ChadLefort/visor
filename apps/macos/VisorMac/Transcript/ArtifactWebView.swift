import SwiftUI
import VisorKit
import WebKit

struct ArtifactWebView: NSViewRepresentable {
  let url: URL
  let client: VisorClient
  let load: PageLoad

  func makeCoordinator() -> ArtifactPageDelegate { ArtifactPageDelegate(url: url, client: client, load: load) }

  func makeNSView(context: Context) -> WKWebView { context.coordinator.makeWebView() }

  func updateNSView(_ web: WKWebView, context: Context) {}
}
