import SwiftUI
import VisorKit

struct ServerCardRow: View {
  let system: ServersOverview.System
  let range: String

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      HStack(spacing: 10) {
        Circle().fill(ServerState.color(system.status)).frame(width: 9, height: 9)
        Text(system.name).font(.system(size: 18, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)
          .fixedSize()

        if let os = system.os, !os.isEmpty {
          Text(os).foregroundStyle(Palette.dim).lineLimit(1).layoutPriority(1).help(os)
        }

        Spacer(minLength: Space.xxs)

        Text(ServerText.status(system.status, uptime: system.uptime))
          .foregroundStyle(system.status == .down ? Palette.red : Palette.muted)
          .lineLimit(1)
          .fixedSize()
      }
      .font(.desk(.body))
      .frame(minHeight: 28)

      ServerCardReadings(system: system, range: range, sparkHeight: 48, meterSpacing: 10)

      if let facts = system.cardFooter { footer(facts) }
    }
  }

  private func footer(_ facts: String) -> some View {
    Text(facts)
      .font(.desk(.body))
      .monospacedDigit()
      .foregroundStyle((system.unhealthyContainers ?? 0) > 0 ? Palette.red : Palette.muted)
      .lineLimit(1)
      .frame(minHeight: 22)
      .padding(.top, Space.sm)
      .frame(maxWidth: .infinity, alignment: .leading)
      .overlay(alignment: .top) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
  }
}
