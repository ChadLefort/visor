import SwiftUI
import VisorKit

struct ServerStatusSection: View {
  let system: ServersOverview.System

  var body: some View {
    Section {
      #if os(macOS)
        ViewThatFits(in: .horizontal) {
          HStack(spacing: 12) {
            pill
            facts
            HStack(spacing: 6) { badges }.fixedSize()
          }

          stacked
        }
        .padding(.vertical, 2)
      #else
        stacked.padding(.vertical, 2)
      #endif
    }
    .listRowBackground(Palette.panel)
  }

  private var stacked: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 10) {
        pill
        #if !os(macOS)
          temperature
        #endif
        Spacer(minLength: 0)
      }

      facts

      if !metaBadges.isEmpty {
        ScrollView(.horizontal) {
          HStack(spacing: 6) { badges }
        }
        .scrollIndicators(.hidden)
        .scrollEdgeFades(.horizontal)
      }
    }
  }

  private var pill: some View {
    HStack(spacing: 6) {
      Circle().fill(ServerState.color(system.status)).frame(width: 8, height: 8)
      Text(ServerText.status(system.status, uptime: system.uptime))
        .font(ServerType.medium)
        .foregroundStyle(ServerState.color(system.status))
    }
    .padding(.horizontal, 10)
    .padding(.vertical, 4)
    .background(ServerState.pillBackground(system.status), in: Capsule())
  }

  @ViewBuilder private var temperature: some View {
    if let temperature = system.temperature {
      let tone = ServerText.temperatureTone(temperature)

      Text(ServerText.temperature(temperature))
        .font(ServerType.reading(tone == .normal ? .regular : .medium))
        .foregroundStyle(tone == .normal ? Palette.muted : ServerState.temperatureColor(temperature))
    }
  }

  @ViewBuilder private var facts: some View {
    if let facts = ServerText.facts(os: system.os, cores: system.cores, memory: system.memory, agent: system.agent) {
      Text(facts)
        .font(ServerType.note)
        .foregroundStyle(Palette.dim)
    }
  }

  private var badges: some View {
    ForEach(metaBadges, id: \.label) { badge in
      Text(badge.label)
        .font(ServerType.small.weight(.medium))
        .foregroundStyle(badge.tint)
        .padding(.horizontal, 8)
        .padding(.vertical, 3)
        .background(badge.background, in: Capsule())
    }
  }

  private var metaBadges: [(label: String, tint: Color, background: Color)] {
    var badges: [(label: String, tint: Color, background: Color)] = []

    if let kernel = system.kernel, !kernel.isEmpty {
      badges.append(("Linux \(kernel)", Palette.muted, Palette.panelDark))
    }

    if system.podman == true {
      badges.append(("Podman", Palette.muted, Palette.panelDark))
    }

    if let services = system.services {
      if services.failed > 0 {
        badges.append(
          (
            "\(services.failed) failed / \(services.total) services",
            Palette.red, Palette.red.opacity(0.14)
          ))
      } else {
        badges.append(("\(services.total) services", Palette.muted, Palette.panelDark))
      }
    }

    if let updates = system.updates {
      let security = updates.security.map { $0 > 0 ? " (\($0) security)" : "" } ?? ""
      let hasSecurity = (updates.security ?? 0) > 0
      badges.append(
        (
          "\(updates.total) \(updates.total == 1 ? "update" : "updates")\(security)",
          hasSecurity ? Palette.yellow : Palette.muted,
          hasSecurity ? Palette.yellow.opacity(0.14) : Palette.panelDark
        ))
    }

    return badges
  }
}

struct ServerNowMeters: View {
  let system: ServersOverview.System

  var body: some View {
    let swap = ServerText.swapMeter(system.swap)

    ServerMeterBar(
      label: "CPU", percent: system.cpu,
      detail: ServerText.cpuDetail(cores: system.cores, load: system.load))
    ServerMeterBar(
      label: "Memory", percent: system.memoryPercent, detail: system.memory.map(ServerText.usage))
    ServerMeterBar(
      label: "Disk", percent: system.diskPercent, detail: system.disk.map(ServerText.usage))

    if let swap {
      ServerMeterBar(label: "Swap", percent: swap.percent, detail: swap.detail)
    }

    ForEach(system.disks ?? []) { disk in
      ServerMeterBar(
        label: disk.name, percent: disk.percent, detail: disk.usage.map(ServerText.usage))
    }

    ForEach(system.gpus ?? []) { gpu in
      let detail = [
        gpu.memory.map { "VRAM \(ServerText.usage($0))" },
        gpu.power.map { "\(Int($0.rounded())) W" },
      ]
      .compactMap { $0 }
      .joined(separator: " · ")

      ServerMeterBar(
        label: gpu.name, percent: gpu.usage, detail: detail.isEmpty ? nil : detail)
    }
  }
}

struct ServerDetailGhost: View {
  let name: String

  var body: some View {
    Section {
      VStack(alignment: .leading, spacing: 8) {
        Text("Up 12 days").font(.footnote.weight(.medium))
        Text("Ubuntu 24.04 · 8 cores · 16 GB").font(.footnote)
      }
      .ghost(label: "Loading \(name)")
    }
    .listRowBackground(Palette.panel)

    Section("Now") {
      VStack(alignment: .leading, spacing: 12) {
        ServerMeterBar(label: "CPU", percent: 24, detail: "8 cores · load 0.8")
        ServerMeterBar(label: "Memory", percent: 52, detail: "8.3 of 16 GB")
        ServerMeterBar(label: "Disk", percent: 64, detail: "160 of 250 GB")
      }
      .padding(.vertical, 4)
      .ghost(1)
    }
    .listRowBackground(Palette.panel)

    ForEach(Array(["CPU", "Memory", "Network", "Disk I/O"].enumerated()), id: \.offset) { index, title in
      Section {
        VStack(alignment: .leading, spacing: 8) {
          HStack {
            Text(title).font(.subheadline.weight(.semibold))
            Spacer()
            Text("12%").font(.mono(13))
          }

          RoundedRectangle(cornerRadius: 6).fill(Palette.border).frame(height: 150)
        }
        .padding(.vertical, 4)
        .ghost(index + 2)
      }
      .listRowBackground(Palette.panel)
    }
  }
}

struct ServerDetailCharts: View {
  let detail: ServerDetail
  let range: String

  var body: some View {
    let series = detail.series
    let shortRange = ServerRanges.isShort(detail.range ?? range)
    let memoryTop = detail.system.memory?.total ?? ServerText.niceBytes(series.memory.max() ?? 0)
    let networkTop = ServerText.niceBytes(max(series.recv.max() ?? 0, series.sent.max() ?? 0))
    let diskTop = ServerText.niceBytes(max(series.read.max() ?? 0, series.write.max() ?? 0))

    ServerChartSection(
      title: "CPU",
      now: ServerText.percent(detail.system.cpu),
      timestamps: series.at,
      series: [("CPU", series.cpu)],
      ceiling: 100,
      shortRange: shortRange,
      format: ServerText.percent)

    ServerChartSection(
      title: "Memory",
      now: detail.system.memory.map(ServerText.usage),
      timestamps: series.at,
      series: [("Memory", series.memory)],
      ceiling: memoryTop,
      shortRange: shortRange,
      format: ServerText.bytes)

    ServerChartSection(
      title: "Network",
      timestamps: series.at,
      series: [("Received", series.recv), ("Sent", series.sent)],
      ceiling: networkTop,
      shortRange: shortRange,
      format: ServerText.rate)

    ServerChartSection(
      title: "Disk I/O",
      timestamps: series.at,
      series: [("Read", series.read), ("Write", series.write)],
      ceiling: diskTop,
      shortRange: shortRange,
      format: ServerText.rate)

    extraCharts(series: series, shortRange: shortRange)
  }

  @ViewBuilder
  private func extraCharts(series: ServerDetail.Series, shortRange: Bool) -> some View {
    ServerThermalSection(
      system: detail.system, values: series.temperature, timestamps: series.at, shortRange: shortRange)

    if let gpu = series.gpu, !gpu.isEmpty {
      ServerChartSection(
        title: "GPU",
        now: ServerText.percent(detail.system.gpus?.first?.usage ?? gpu.last ?? 0),
        timestamps: series.at,
        series: [("GPU", gpu)],
        ceiling: 100,
        shortRange: shortRange,
        format: ServerText.percent)
    }

    if let history = detail.containerSeries, !history.at.isEmpty, !history.items.isEmpty {
      ServerChartSection(
        title: "CPU by container",
        timestamps: history.at,
        series: history.items.map { ($0.name, $0.cpu) },
        ceiling: ServerText.containerCPUCeiling(history.items.flatMap(\.cpu)),
        shortRange: shortRange,
        format: ServerText.percent)

      ServerChartSection(
        title: "Memory by container",
        timestamps: history.at,
        series: history.items.map { ($0.name, $0.memory) },
        ceiling: ServerText.niceBytes(history.items.flatMap(\.memory).max() ?? 0),
        shortRange: shortRange,
        format: ServerText.bytes)
    }
  }
}

struct ServerChartSection: View {
  let title: String
  var now: String?
  let timestamps: [Double]
  let series: [(name: String, values: [Double])]
  let ceiling: Double
  let shortRange: Bool
  let format: (Double) -> String

  var body: some View {
    let colors = ServerState.seriesColors

    Section {
      ServerLineChart(
        title: title,
        now: now,
        timestamps: timestamps,
        series: series.enumerated().map { index, line in
          ServerChartSeries(name: line.name, color: colors[index % colors.count], values: line.values)
        },
        ceiling: ceiling,
        shortRange: shortRange,
        format: format)
    }
    .listRowBackground(Palette.panel)
  }
}
