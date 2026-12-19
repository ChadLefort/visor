import SwiftUI
import VisorKit
import WebKit

struct ArtifactWebView: UIViewRepresentable {
  let url: URL
  let client: VisorClient
  let load: PageLoad

  func makeCoordinator() -> ArtifactPageDelegate { ArtifactPageDelegate(url: url, client: client, load: load) }

  func makeUIView(context: Context) -> WKWebView { context.coordinator.makeWebView() }

  func updateUIView(_ web: WKWebView, context: Context) {}
}
