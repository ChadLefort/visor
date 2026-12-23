import SwiftUI
import VisorKit

struct SiteScreen: View {
  @Environment(AppModel.self) private var app
  let site: Site?
  @State private var model: BrowserPaneModel?

  init(site: Site?, layout: SiteLayout?) {
    _ = layout
    self.site = site
  }

  var body: some View {
    if app.client != nil {
      if let site, site.address == nil {
        ContentUnavailableView("\(site.title) stopped", systemImage: "globe", description: Text(site.localUrl))
          .pageTitle(site.shownTitle)
      } else if let model {
        BrowserPaneView(model: model)
          .pageTitle(model.title, subtitle: model.subtitle)
      } else {
        Color.clear.onAppear {
          model = BrowserPaneModel(urls: site?.address.map { [$0.absoluteString] } ?? [])
        }
      }
    } else {
      ContentUnavailableView("Not connected", systemImage: "network.slash")
        .pageTitle("Browser")
    }
  }
}
