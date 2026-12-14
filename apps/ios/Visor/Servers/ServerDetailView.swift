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
  @State private var containerQuery = ""
  @State private var containerFilter: ContainerFilter = .all
  @State private var containerSort: ContainerSort = .cpu

  var body: some View {
    List {
      if let detail {
        statusSection(detail.system)
        nowSection(detail.system)
        ServerDetailCharts(detail: detail, range: range)
        containersSection(detail)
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
    let badges = metaBadges(system)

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
            Text(ServerText.temperature(temperature))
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

        if !badges.isEmpty {
          ScrollView(.horizontal) {
            HStack(spacing: 6) {
              ForEach(badges, id: \.label) { badge in
                Text(badge.label)
                  .font(.caption2.weight(.medium))
                  .foregroundStyle(badge.tint)
                  .padding(.horizontal, 8)
                  .padding(.vertical, 3)
                  .background(badge.background, in: Capsule())
              }
            }
          }
          .scrollIndicators(.hidden)
        }
      }
      .padding(.vertical, 2)
    }
    .listRowBackground(Palette.panel)
  }

  private func metaBadges(
    _ system: ServersOverview.System
  ) -> [(label: String, tint: Color, background: Color)] {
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

        if let temperatures = system.temperatures, !temperatures.isEmpty {
          Divider().overlay(Palette.borderSubtle)
          ScrollView(.horizontal) {
            HStack(spacing: 8) {
              ForEach(temperatures) { sensor in
                HStack(spacing: 5) {
                  Text(sensor.name).font(.caption2).foregroundStyle(Palette.muted)
                  Text(ServerText.temperature(sensor.celsius))
                    .font(.mono(11, weight: .medium))
                    .foregroundStyle(Palette.text)
                }
                .padding(.horizontal, 9)
                .padding(.vertical, 4)
                .background(Palette.panelDark, in: Capsule())
              }
            }
          }
          .scrollIndicators(.hidden)
        }
      }
      .padding(.vertical, 4)
    }
    .listRowBackground(Palette.panel)
  }

  @ViewBuilder
  private func containersSection(_ detail: ServerDetail) -> some View {
    if !detail.containers.isEmpty {
      let allItems = detail.containers.map {
        ContainerItem(systemId: detail.system.id, systemName: detail.system.name, container: $0)
      }
      let unhealthyCount = allItems.filter { $0.health == .unhealthy }.count
      let updatableCount = allItems.filter(\.updatable).count
      let stoppedCount = allItems.filter { ServerText.isContainerStopped($0.status) }.count
      let filtered = ContainerItem.filterAndSort(
        allItems, query: containerQuery, filter: containerFilter, hostId: nil, sort: containerSort)
      let isFiltered = !containerQuery.isEmpty || containerFilter != .all || containerSort != .cpu
      let limit = ServerText.busyContainerLimit
      let shown = (showAllContainers || isFiltered) ? filtered : Array(filtered.prefix(limit))
      let busiest = filtered.map(\.cpu).max() ?? 1

      Section {
        ContainerFilterBar(
          query: $containerQuery, filter: $containerFilter, sort: $containerSort,
          hostId: .constant(nil), hosts: [], totalCount: allItems.count,
          unhealthyCount: unhealthyCount, updatableCount: updatableCount, stoppedCount: stoppedCount)

        if shown.isEmpty {
          Text("No matching containers.")
            .font(.footnote)
            .foregroundStyle(Palette.dim)
        } else {
          ForEach(shown) { item in
            NavigationLink(value: item.route) {
              ServerContainerRow(item: item, busiest: busiest)
            }
          }
        }

        if !isFiltered && filtered.count > limit {
          Button(showAllContainers ? "Show fewer" : "Show all \(filtered.count)") {
            withAnimation(.snappy) { showAllContainers.toggle() }
          }
          .font(.subheadline.weight(.medium))
          .foregroundStyle(Palette.accent)
        }
      } header: {
        HStack {
          Text("Containers")
          Spacer()
          Text("\(allItems.count) running")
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

private struct ServerDetailCharts: View {
  let detail: ServerDetail
  let range: String

  var body: some View {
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

    extraCharts(series: series, shortRange: shortRange)
  }

  @ViewBuilder
  private func extraCharts(series: ServerDetail.Series, shortRange: Bool) -> some View {
    if let temperatures = series.temperature, !temperatures.isEmpty {
      let tempTop = max(80, ceil((temperatures.max() ?? 0) / 10) * 10 + 10)

      Section {
        ServerLineChart(
          title: "Temperature",
          now: ServerText.temperature(detail.system.temperature ?? temperatures.last ?? 0),
          timestamps: series.at,
          series: [
            ServerChartSeries(name: "Temperature", color: ServerState.seriesSecond, values: temperatures)
          ],
          ceiling: tempTop,
          shortRange: shortRange,
          format: ServerText.temperature)
      }
      .listRowBackground(Palette.panel)
    }

    if let gpu = series.gpu, !gpu.isEmpty {
      Section {
        ServerLineChart(
          title: "GPU",
          now: ServerText.percent(detail.system.gpus?.first?.usage ?? gpu.last ?? 0),
          timestamps: series.at,
          series: [ServerChartSeries(name: "GPU", color: ServerState.seriesFirst, values: gpu)],
          ceiling: 100,
          shortRange: shortRange,
          format: ServerText.percent)
      }
      .listRowBackground(Palette.panel)
    }

    if let history = detail.containerSeries, !history.at.isEmpty, !history.items.isEmpty {
      let palette = ServerState.seriesColors
      let cpuPeak = max(10, history.items.flatMap(\.cpu).max() ?? 0)
      let cpuTop: Double =
        cpuPeak <= 10 ? 10 : cpuPeak <= 25 ? 25 : cpuPeak <= 50 ? 50 : ceil(cpuPeak / 20) * 20
      let memTop = ServerText.niceBytes(history.items.flatMap(\.memory).max() ?? 0)

      Section {
        ServerLineChart(
          title: "CPU by container",
          timestamps: history.at,
          series: history.items.enumerated().map { index, item in
            ServerChartSeries(name: item.name, color: palette[index % palette.count], values: item.cpu)
          },
          ceiling: cpuTop,
          shortRange: shortRange,
          format: ServerText.percent)
      }
      .listRowBackground(Palette.panel)

      Section {
        ServerLineChart(
          title: "Memory by container",
          timestamps: history.at,
          series: history.items.enumerated().map { index, item in
            ServerChartSeries(name: item.name, color: palette[index % palette.count], values: item.memory)
          },
          ceiling: memTop,
          shortRange: shortRange,
          format: ServerText.bytes)
      }
      .listRowBackground(Palette.panel)
    }
  }
}
