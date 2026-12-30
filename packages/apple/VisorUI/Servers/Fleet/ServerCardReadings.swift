import SwiftUI
import VisorKit

struct ServerCardReadings: View {
  let system: ServersOverview.System
  let range: String
  let sparkHeight: CGFloat
  let meterSpacing: CGFloat

  var body: some View {
    let dimmed = system.status == .down || system.status == .paused

    Group {
      VStack(alignment: .leading, spacing: 4) {
        HStack {
          Text("CPU, \(ServerRanges.span(range))")
          Spacer()
          Text("Now \(ServerText.percent(system.cpu)), peak \(ServerText.percent(ServerText.sparkPeak(system.spark)))")
            .monospacedDigit()
        }
        .font(ServerType.detail)
        .foregroundStyle(Palette.dim)

        Spark(points: system.spark ?? []).frame(height: sparkHeight)
      }

      VStack(alignment: .leading, spacing: meterSpacing) {
        ServerMeterBar(label: "CPU", percent: system.cpu)
        ServerMeterBar(label: "Memory", percent: system.memoryPercent, detail: system.memory.map(ServerText.usage))
        ServerMeterBar(label: "Disk", percent: system.diskPercent, detail: system.disk.map(ServerText.usage))
      }
    }
    .opacity(dimmed ? 0.55 : 1)
  }
}

extension ServersOverview.System {
  var cardFooter: String? {
    let traffic = network.map { ["↓ \(ServerText.rate($0.recv))  ↑ \(ServerText.rate($0.sent))"] } ?? []
    let parts =
      traffic
      + ServerText.footerFacts(
        temperature: temperature, containers: containers, load: load, unhealthyContainers: unhealthyContainers)

    return parts.isEmpty ? nil : parts.joined(separator: " · ")
  }
}
