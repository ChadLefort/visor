import SwiftUI
import VisorKit

/// The dev servers a conversation's worktree runs, under its reply; a tap opens one in the app.
struct SiteChips: View {
  @Environment(AppModel.self) private var app
  let key: String

  var body: some View {
    let sites = app.sites.running(for: key)

    WrappingRow(spacing: 6) {
      ForEach(sites) { site in
        Button {
          app.path.append(.site(site, .phone))
        } label: {
          HStack(spacing: 5) {
            Circle().fill(Palette.green).frame(width: 6, height: 6)
            Text(site.title).font(.mono(12)).foregroundStyle(Palette.text).lineLimit(1)
          }
          .padding(.horizontal, 10)
          .frame(minHeight: 30)
          .glassEffect(Palette.glass.interactive(), in: .capsule)
        }
        .buttonStyle(.plain)
        .contextMenu { SiteActions(site: site) }
      }
    }
    .task(id: key) { await app.sites.load(app.client) }
  }
}
