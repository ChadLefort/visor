import SwiftUI
import VisorKit

struct SiteScreen: View {
  @Environment(AppModel.self) private var app
  let site: Site?
  @State private var model: BrowserPaneModel

  init(site: Site?, layout: SiteLayout?) {
    _ = layout
    self.site = site
    _model = State(
      initialValue: BrowserPaneModel(urls: site?.address.map { [$0.absoluteString] } ?? []))
  }

  var body: some View {
    if app.client != nil {
      if let site, site.address == nil {
        ContentUnavailableView("\(site.title) stopped", systemImage: "globe", description: Text(site.localUrl))
          .pageTitle(site.shownTitle)
      } else {
        BrowserPaneView(model: model)
          .pageTitle(model.title, subtitle: model.subtitle)
      }
    } else {
      ContentUnavailableView("Not connected", systemImage: "network.slash")
        .pageTitle("Browser")
    }
  }
}
