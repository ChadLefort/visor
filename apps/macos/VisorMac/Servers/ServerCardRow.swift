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
      .font(.system(size: 14))
      .frame(minHeight: 28)

      VStack(alignment: .leading, spacing: Space.xxs) {
        HStack {
          Text("CPU, \(ServerRanges.span(range))")
          Spacer()
          Text("Now \(ServerText.percent(system.cpu)), peak \(ServerText.percent(peak))").monospacedDigit()
        }
        .font(.system(size: 12))
        .foregroundStyle(Palette.dim)

        Spark(points: system.spark ?? []).frame(height: 48)
      }
      .opacity(dimmed ? 0.55 : 1)

      VStack(alignment: .leading, spacing: 10) {
        ServerMeterBar(label: "CPU", percent: system.cpu)
        ServerMeterBar(
          label: "Memory", percent: system.memoryPercent, detail: system.memory.map(ServerText.usage))
        ServerMeterBar(label: "Disk", percent: system.diskPercent, detail: system.disk.map(ServerText.usage))
      }
      .opacity(dimmed ? 0.55 : 1)

      if system.network != nil || !facts.isEmpty {
        footer(network: system.network, facts: facts)
      }
    }
  }

  private func footer(network: ServersOverview.Rate?, facts: [String]) -> some View {
    let parts =
      (network.map { ["↓ \(ServerText.rate($0.recv))  ↑ \(ServerText.rate($0.sent))"] } ?? []) + facts

    return Text(parts.joined(separator: " · "))
      .font(.system(size: 14))
      .monospacedDigit()
      .foregroundStyle((system.unhealthyContainers ?? 0) > 0 ? Palette.red : Palette.muted)
      .lineLimit(1)
      .frame(minHeight: 22)
      .padding(.top, Space.sm)
      .frame(maxWidth: .infinity, alignment: .leading)
      .overlay(alignment: .top) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
  }
}
