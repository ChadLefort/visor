import SwiftUI
import VisorKit
import WebKit

#if os(macOS)
  struct ArtifactWebView: NSViewRepresentable {
    let url: URL
    let client: VisorClient
    let load: PageLoad

    func makeCoordinator() -> ArtifactPageDelegate { ArtifactPageDelegate(url: url, client: client, load: load) }

    func makeNSView(context: Context) -> WKWebView { context.coordinator.makeWebView() }

    func updateNSView(_ web: WKWebView, context: Context) { context.coordinator.client = client }
  }
#else
  struct ArtifactWebView: UIViewRepresentable {
    let url: URL
    let client: VisorClient
    let load: PageLoad

    func makeCoordinator() -> ArtifactPageDelegate { ArtifactPageDelegate(url: url, client: client, load: load) }

    func makeUIView(context: Context) -> WKWebView { context.coordinator.makeWebView() }

    func updateUIView(_ web: WKWebView, context: Context) { context.coordinator.client = client }
  }
#endif
