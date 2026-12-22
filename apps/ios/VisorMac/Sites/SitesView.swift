import AppKit
import SwiftUI
import VisorKit

@MainActor
final class BrowserPlace {
  static let shared = BrowserPlace()

  let model = BrowserPaneModel()
}

struct SitesView: View {
  @Environment(AppModel.self) private var app
  @Environment(DrawerWidths.self) private var drawers
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var pane
  private let model = BrowserPlace.shared.model

  var body: some View {
    if app.client != nil {
      let title = model.session.shown?.address == nil ? "Browser" : model.title

      BrowserPaneView(model: model, showsTabs: !sidebarListsTabs)
        .pageTitle(title, subtitle: model.subtitle)
    } else {
      ContentUnavailableView("Not connected", systemImage: "network.slash")
        .pageTitle("Browser")
    }
  }

  // oxlint-disable-next-line visor/comments -- a split keeps the row of tabs so moving focus doesn't resize the page
  /// The sidebar follows the focused pane, so beside another pane the page keeps its own row of tabs. Its developer
  /// tools don't count, since the sidebar stays on the browser for them.
  private var sidebarListsTabs: Bool {
    let others = paneStore.shown.panes.filter { paneStore.models[$0]?.tools?.session !== model.session }

    return drawers.slide.columnOpen && !keyboard.focusing && others.count == 1 && paneStore.ownsSidebar(pane)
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
