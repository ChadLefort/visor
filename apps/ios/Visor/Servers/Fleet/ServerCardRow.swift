import SwiftUI
import VisorKit

struct ServerCardRow: View {
  let system: ServersOverview.System
  let range: String

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack(spacing: 8) {
        Circle().fill(ServerState.color(system.status)).frame(width: 9, height: 9)
        Text(system.name).font(.headline).foregroundStyle(Palette.text).lineLimit(1)

        if let os = system.os, !os.isEmpty {
          Text(os).font(.caption).foregroundStyle(Palette.dim).lineLimit(1)
        }

        Spacer(minLength: 4)

        Text(ServerText.status(system.status, uptime: system.uptime))
          .font(.footnote)
          .foregroundStyle(system.status == .down ? Palette.red : Palette.muted)
          .lineLimit(1)
      }

      ServerCardReadings(system: system, range: range, sparkHeight: 44, meterSpacing: 8)

      if let facts = system.cardFooter { footer(facts) }
    }
    .padding(.vertical, 6)
  }

  private func footer(_ facts: String) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      Divider().overlay(Palette.borderSubtle)
      Text(facts)
        .font(.mono(11))
        .foregroundStyle((system.unhealthyContainers ?? 0) > 0 ? Palette.red : Palette.muted)
        .lineLimit(2)
    }
  }
}
