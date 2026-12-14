import SwiftUI
import VisorKit

struct ServerDetailView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let id: String
  let name: String
  @State private var range = ServerRanges.all.first ?? "1h"
  @State private var reading = Resource<ServerDetail>()
  @State private var showAllContainers = false

  var body: some View {
    List {
      if let detail {
        statusSection(detail.system)
        nowSection(detail.system)
        chartSections(detail)
        containersSection(detail.containers)
      } else if let problem = reading.problem {
        Text(problem).foregroundStyle(Palette.red).listRowBackground(Palette.panel)
      } else {
        skeletonSections
      }
    }
    .listScreen()
    .pageTitle(detail?.system.name ?? name)
    .toolbar {
      if let raw = detail?.url, let url = URL(string: raw) {
        ToolbarItem(placement: .topBarTrailing) {
          Button("Open Beszel", systemImage: "safari") { openURL(url) }
        }
      }
    }
    .pinnedBar(.top) {
      Picker("Range", selection: $range) {
        ForEach(ServerRanges.all, id: \.self) { Text($0).tag($0) }
      }
      .segmentedTabs(range)
    }
    .task(id: range) { await follow() }
    .ringRefreshable { await load() }
  }

  private var detail: ServerDetail? { reading.value }

  private func statusSection(_ system: ServersOverview.System) -> some View {
    let facts = ServerText.facts(
      os: system.os, cores: system.cores, memory: system.memory, agent: system.agent)

    return Section {
      VStack(alignment: .leading, spacing: 8) {
        HStack(spacing: 10) {
          HStack(spacing: 6) {
            Circle().fill(ServerState.color(system.status)).frame(width: 8, height: 8)
            Text(ServerText.status(system.status, uptime: system.uptime))
              .font(.footnote.weight(.medium))
              .foregroundStyle(ServerState.color(system.status))
          }
          .padding(.horizontal, 10)
          .padding(.vertical, 4)
          .background(ServerState.pillBackground(system.status), in: Capsule())

          if let temperature = system.temperature {
            Text("\(Int(temperature.rounded())) °C")
              .font(.mono(12))
              .foregroundStyle(Palette.muted)
          }

          Spacer(minLength: 0)
        }

        if let facts {
          Text(facts)
            .font(.footnote)
            .foregroundStyle(Palette.dim)
        }
      }
      .padding(.vertical, 2)
    }
    .listRowBackground(Palette.panel)
  }

  private func nowSection(_ system: ServersOverview.System) -> some View {
    let swap = ServerText.swapMeter(system.swap)

    return Section("Now") {
      VStack(alignment: .leading, spacing: 12) {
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
          ServerMeterBar(label: disk.name, percent: disk.percent)
        }
      }
      .padding(.vertical, 4)
    }
    .listRowBackground(Palette.panel)
  }

  @ViewBuilder
  private func chartSections(_ detail: ServerDetail) -> some View {
    let series = detail.series
    let shortRange = ServerRanges.isShort(detail.range ?? range)
    let memoryTop = detail.system.memory?.total ?? ServerText.niceBytes(series.memory.max() ?? 0)
    let networkTop = ServerText.niceBytes(max(series.recv.max() ?? 0, series.sent.max() ?? 0))
    let diskTop = ServerText.niceBytes(max(series.read.max() ?? 0, series.write.max() ?? 0))

    Section {
      ServerLineChart(
        title: "CPU",
        now: ServerText.percent(detail.system.cpu),
        timestamps: series.at,
        series: [ServerChartSeries(name: "CPU", color: ServerState.seriesFirst, values: series.cpu)],
        ceiling: 100,
        shortRange: shortRange,
        format: ServerText.percent)
    }
    .listRowBackground(Palette.panel)

    Section {
      ServerLineChart(
        title: "Memory",
        now: detail.system.memory.map(ServerText.usage),
        timestamps: series.at,
        series: [ServerChartSeries(name: "Memory", color: ServerState.seriesFirst, values: series.memory)],
        ceiling: memoryTop,
        shortRange: shortRange,
        format: ServerText.bytes)
    }
    .listRowBackground(Palette.panel)

    Section {
      ServerLineChart(
        title: "Network",
        timestamps: series.at,
        series: [
          ServerChartSeries(name: "Received", color: ServerState.seriesFirst, values: series.recv),
          ServerChartSeries(name: "Sent", color: ServerState.seriesSecond, values: series.sent),
        ],
        ceiling: networkTop,
        shortRange: shortRange,
        format: ServerText.rate)
    }
    .listRowBackground(Palette.panel)

    Section {
      ServerLineChart(
        title: "Disk I/O",
        timestamps: series.at,
        series: [
          ServerChartSeries(name: "Read", color: ServerState.seriesFirst, values: series.read),
          ServerChartSeries(name: "Write", color: ServerState.seriesSecond, values: series.write),
        ],
        ceiling: diskTop,
        shortRange: shortRange,
        format: ServerText.rate)
    }
    .listRowBackground(Palette.panel)
  }

  @ViewBuilder
  private func containersSection(_ containers: [ServerDetail.Container]) -> some View {
    if !containers.isEmpty {
      let limit = ServerText.busyContainerLimit
      let shown = showAllContainers ? containers : Array(containers.prefix(limit))
      let busiest = containers.first?.cpu ?? 0

      Section {
        ForEach(shown) { container in
          ServerContainerRow(container: container, busiest: busiest)
        }

        if containers.count > limit {
          Button(showAllContainers ? "Show fewer" : "Show all \(containers.count)") {
            withAnimation(.snappy) { showAllContainers.toggle() }
          }
          .font(.subheadline.weight(.medium))
          .foregroundStyle(Palette.accent)
        }
      } header: {
        HStack {
          Text("Containers")
          Spacer()
          Text("\(containers.count) running, busiest first")
            .font(.caption)
            .foregroundStyle(Palette.dim)
            .textCase(nil)
        }
      }
      .listRowBackground(Palette.panel)
    }
  }

  @ViewBuilder
  private var skeletonSections: some View {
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

  private func follow() async {
    await load()
    await reading.poll(app.client, every: .seconds(30)) { try await $0.server(id, range: range) }
  }

  private func load() async {
    await reading.load(app.client) { try await $0.server(id, range: range) }
  }
}

private struct ServerContainerRow: View {
  let container: ServerDetail.Container
  let busiest: Double

  private var cpuShare: Double {
    min(1, max(0.02, container.cpu / max(busiest, 1)))
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(container.name)
          .font(.mono(13))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
        Spacer(minLength: 4)
        Text(ServerText.bytes(container.memory))
          .font(.mono(12))
          .foregroundStyle(Palette.muted)
      }

      HStack(spacing: 10) {
        GeometryReader { geometry in
          ZStack(alignment: .leading) {
            RoundedRectangle(cornerRadius: 3, style: .continuous)
              .fill(Palette.borderSubtle)
            RoundedRectangle(cornerRadius: 3, style: .continuous)
              .fill(ServerState.seriesFirst)
              .frame(width: max(3, geometry.size.width * cpuShare))
          }
        }
        .frame(height: 6)

        Text(ServerText.containerCPU(container.cpu))
          .font(.mono(11))
          .foregroundStyle(Palette.text)
          .monospacedDigit()
          .frame(width: 42, alignment: .trailing)

        if container.recv != nil || container.sent != nil {
          Text("↓ \(ServerText.rate(container.recv ?? 0))  ↑ \(ServerText.rate(container.sent ?? 0))")
            .font(.mono(11))
            .foregroundStyle(Palette.dim)
            .lineLimit(1)
        }
      }
    }
    .padding(.vertical, 2)
  }
}
