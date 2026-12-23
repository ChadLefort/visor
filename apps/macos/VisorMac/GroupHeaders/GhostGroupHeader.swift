import SwiftUI

struct GhostGroupHeader: View {
  let title: String
  let symbol: String
  let wave: Int

  var body: some View {
    GroupHeader(
      title: title, count: GhostSamples.tickets.count, closed: false, fold: {},
      icon: { Image(systemName: symbol).font(.system(size: 15)) }
    )
    .ghost(wave)
    .cardHeader(open: true)
  }
}
