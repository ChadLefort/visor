import SwiftUI
import VisorKit

struct ServerCardRow: View {
  let system: ServersOverview.System
  let range: String

  private var dimmed: Bool { system.status == .down || system.status == .paused }

  var body: some View {
    let peak = ServerText.sparkPeak(system.spark)
    let facts = ServerText.footerFacts(
      temperature: system.temperature, containers: system.containers, load: system.load,
      unhealthyContainers: system.unhealthyContainers)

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

      VStack(alignment: .leading, spacing: 4) {
        HStack {
          Text("CPU, \(ServerRanges.span(range))")
          Spacer()
          Text("Now \(ServerText.percent(system.cpu)), peak \(ServerText.percent(peak))")
            .monospacedDigit()
        }
        .font(.caption)
        .foregroundStyle(Palette.dim)

        Spark(points: system.spark ?? []).frame(height: 44)
      }
      .opacity(dimmed ? 0.55 : 1)

      VStack(alignment: .leading, spacing: 8) {
        ServerMeterBar(label: "CPU", percent: system.cpu)
        ServerMeterBar(
          label: "Memory", percent: system.memoryPercent, detail: system.memory.map(ServerText.usage))
        ServerMeterBar(
          label: "Disk", percent: system.diskPercent, detail: system.disk.map(ServerText.usage))
      }
      .opacity(dimmed ? 0.55 : 1)

      if system.network != nil || !facts.isEmpty {
        footer(network: system.network, facts: facts)
      }
    }
    .padding(.vertical, 6)
  }

  private func footer(network: ServersOverview.Rate?, facts: [String]) -> some View {
    let parts =
      (network.map { ["↓ \(ServerText.rate($0.recv))  ↑ \(ServerText.rate($0.sent))"] } ?? []) + facts
    let hasUnhealthy = (system.unhealthyContainers ?? 0) > 0

    return VStack(alignment: .leading, spacing: 8) {
      Divider().overlay(Palette.borderSubtle)
      Text(parts.joined(separator: " · "))
        .font(.mono(11))
        .foregroundStyle(hasUnhealthy ? Palette.red : Palette.muted)
        .lineLimit(2)
    }
  }
}
