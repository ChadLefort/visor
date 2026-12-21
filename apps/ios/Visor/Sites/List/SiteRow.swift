import SwiftUI
import VisorKit

struct SitesGhost: View {
  var body: some View {
    Text("Running now").ghost().cardTitle()

    SwipeCard {
      ForEach(Array(GhostSamples.sites.enumerated()), id: \.offset) { index, site in
        SiteRow(site: site, running: true).ghostRow(index, label: "Loading sites").cardRowSurface()
      }
    }
  }
}

struct SiteRow: View {
  let site: Site
  let running: Bool

  var body: some View {
    HStack(spacing: 10) {
      Circle().fill(running ? Palette.green : Palette.dim).frame(width: 8, height: 8)

      VStack(alignment: .leading, spacing: 2) {
        Text(site.shownTitle).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(1)
        Text(site.rowDetail).font(.mono(11)).foregroundStyle(Palette.muted).lineLimit(1)
      }

      if site.address == nil {
        Spacer()
        Text(running ? "Can't open on \(ThisDevice.name)" : "Stopped").font(.caption).foregroundStyle(Palette.dim)
      }
    }
  }

}

extension Site {
  var rowDetail: String {
    let local = URL(string: localUrl)?.hostAndPort

    return [owner?.label, local ?? localUrl].compactMap(\.self).filter { $0 != shownTitle }.joined(separator: " · ")
  }
}
