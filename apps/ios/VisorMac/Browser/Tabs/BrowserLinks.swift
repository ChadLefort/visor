import SwiftUI
import VisorKit

extension View {
  func opensArtifactsInBrowserPane(_ conversation: String, offered: Bool) -> some View {
    modifier(ArtifactsInPane(conversation: conversation, offered: offered))
  }
}

private struct ArtifactsInPane: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var onward
  @Environment(\.paneModel) private var paneModel
  let conversation: String
  let offered: Bool

  func body(content: Content) -> some View {
    content.environment(
      \.openURL,
      OpenURLAction { url in
        guard offered, let id = Self.artifact(url), let client = app.client else {
          onward(url)

          return .handled
        }

        let store = PaneStore.shared

        if let pane = store.openLinkedPane(for: conversation, kind: .browser, from: paneModel?.id, focusing: true),
          let browser = store.models[pane]?.browserPane
        {
          browser.session.open(url, BrowserReach(client: client, linkedHosts: app.group.hosts)) {
            Self.artifact($0) == id
          }
        }

        return .handled
      })
  }

  private static func artifact(_ url: URL) -> String? {
    guard url.scheme?.lowercased() == "https", url.host()?.lowercased() == "claude.ai" else { return nil }

    let path = /(?:\/code)?\/artifact\/([A-Za-z0-9][A-Za-z0-9_\-]{0,127})\/?/

    return url.path(percentEncoded: true).wholeMatch(of: path).map { String($0.output.1) }
  }
}
