import AppKit
import SwiftUI
import VisorKit

@MainActor
private final class BrowserPlace {
  static let shared = BrowserPlace()

  let model = BrowserPaneModel()
}

struct SitesView: View {
  @Environment(AppModel.self) private var app
  private let model = BrowserPlace.shared.model

  var body: some View {
    if app.client != nil {
      let title = model.session.shown?.address == nil ? "Browser" : model.title

      BrowserPaneView(model: model)
        .pageTitle(title, subtitle: model.subtitle)
    } else {
      ContentUnavailableView("Not connected", systemImage: "network.slash")
        .pageTitle("Browser")
    }
  }
}

struct SiteActions: View {
  let site: Site

  var body: some View {
    if let address = site.address {
      Button("Copy address", systemImage: "doc.on.doc") { Clipboard.copy(site.shareable(address)) }
      Button("Open in your browser", systemImage: "safari") { NSWorkspace.shared.open(address) }
    }
  }
}
