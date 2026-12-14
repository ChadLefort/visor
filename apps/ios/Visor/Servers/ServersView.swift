import SwiftUI
import VisorKit

private enum ServersMode: String, CaseIterable, Identifiable {
  case systems, containers

  var id: String { rawValue }

  var title: String {
    switch self {
    case .systems: "Systems"
    case .containers: "Containers"
    }
  }
}

struct ServersView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  @State private var mode: ServersMode = .systems
  @State private var range = ServerRanges.overview.first ?? "1h"
  @State private var rangedRead = Resource<ServersOverview>()
  @State private var fleetRead = Resource<ContainersOverview>()
  @State private var query = ""
  @State private var filter: ContainerFilter = .all
  @State private var sort: ContainerSort = .cpu
  @State private var hostId: String?

  private var defaultRange: String { ServerRanges.overview.first ?? "1h" }

  private var activeRead: Resource<ServersOverview> {
    range == defaultRange ? app.homeSources.serversRead : rangedRead
  }

  private var overview: ServersOverview? {
    range == defaultRange ? app.homeSources.servers : (rangedRead.value ?? app.homeSources.servers)
  }

  private var beszelURL: URL? {
    (overview?.url ?? fleetRead.value?.url).flatMap(URL.init(string:))
  }

  var body: some View {
    List {
      switch mode {
      case .systems:
        systemsBody
      case .containers:
        containersBody
      }
    }
    .listScreen()
    .pageTitle("Servers")
    .pinnedBar(.top) {
      Picker("View", selection: $mode) {
        ForEach(ServersMode.allCases) { item in
          Text(item.title).tag(item)
        }
      }
      .segmentedTabs(mode)
    }
    .toolbar {
      if mode == .systems {
        ToolbarItem(placement: .topBarTrailing) {
          Menu {
            Picker("Range", selection: $range) {
              ForEach(ServerRanges.overview, id: \.self) { Text($0).tag($0) }
            }
          } label: {
            Label(range, systemImage: "clock")
          }
        }
      }

      if let url = beszelURL {
        ToolbarItem(placement: .topBarTrailing) {
          Button("Open Beszel", systemImage: "safari") { openURL(url) }
        }
      }
    }
    .overlay {
      if mode == .systems {
        ResourceStatus(resource: activeRead, failure: "Can't read the servers", ghosted: true)
      } else {
        ResourceStatus(resource: fleetRead, failure: "Can't read the containers", ghosted: true)
      }
    }
    .task(id: range) { await followSystems() }
    .task(id: mode) {
      if mode == .containers { await followFleet() }
    }
    .ringRefreshable { await refresh() }
  }

  @ViewBuilder
  private var systemsBody: some View {
    if let overview {
      overviewContent(overview)
    } else if activeRead.loading {
      ForEach(Array(GhostSamples.systems.enumerated()), id: \.offset) { index, system in
        ServerCardRow(system: system, range: range)
          .ghostRow(index, label: "Loading servers")
          .listRowBackground(Palette.panel)
      }
    }
  }

  @ViewBuilder
  private var containersBody: some View {
    if let fleet = fleetRead.value {
      fleetContent(fleet)
    } else if fleetRead.loading {
      Section {
        ProgressView("Loading containers…").frame(maxWidth: .infinity).padding(.vertical, 24)
      }
      .listRowBackground(Palette.panel)
    }
  }

  @ViewBuilder
  private func fleetContent(_ fleet: ContainersOverview) -> some View {
    if fleet.containers.isEmpty {
      fleetEmptyState(fleet).listRowBackground(Color.clear)
    } else {
      if let error = fleet.error {
        staleBanner(error).listRowBackground(Palette.panel)
      }

      let allItems = fleet.containers.map(ContainerItem.init(fleet:))
      let hosts = fleet.systems.filter { system in
        fleet.containers.contains { $0.systemId == system.id }
      }
      let unhealthyCount = allItems.filter { $0.health == .unhealthy }.count
      let updatableCount = allItems.filter(\.updatable).count
      let stoppedCount = allItems.filter { ServerText.isContainerStopped($0.status) }.count
      let shown = ContainerItem.filterAndSort(
        allItems, query: query, filter: filter, hostId: hostId, sort: sort)
      let busiest = shown.map(\.cpu).max() ?? 1

      Section {
        ContainerFilterBar(
          query: $query, filter: $filter, sort: $sort, hostId: $hostId, hosts: hosts,
          totalCount: allItems.count, unhealthyCount: unhealthyCount,
          updatableCount: updatableCount, stoppedCount: stoppedCount)
      } header: {
        fleetSubtitle(fleet, hostCount: hosts.count)
      }
      .listRowBackground(Palette.panel)

      Section {
        if shown.isEmpty {
          Text("No matching containers.")
            .font(.footnote)
            .foregroundStyle(Palette.dim)
        } else {
          ForEach(shown) { item in
            NavigationLink(value: item.route) {
              ServerContainerRow(item: item, busiest: busiest, showHost: true)
            }
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
  }

  @ViewBuilder
  private func fleetSubtitle(_ fleet: ContainersOverview, hostCount: Int) -> some View {
    let count = fleet.containers.count
    let base =
      "\(count) \(count == 1 ? "container" : "containers") across \(hostCount) \(hostCount == 1 ? "system" : "systems")"

    if let updated = fleet.readAt.flatMap(ISO8601.date) {
      HStack(spacing: 4) {
        Text("\(base) · updated")
        Text(updated, style: .relative)
        Text("ago")
      }
      .font(.caption)
      .foregroundStyle(Palette.dim)
      .textCase(nil)
    } else {
      Text(base).font(.caption).foregroundStyle(Palette.dim).textCase(nil)
    }
  }

  @ViewBuilder
  private func fleetEmptyState(_ fleet: ContainersOverview) -> some View {
    if let error = fleet.error {
      ContentUnavailableView {
        Label("Visor can't read Beszel", systemImage: "shippingbox")
      } description: {
        Text(error)
      } actions: {
        NavigationLink("Open Beszel Settings") { BeszelView().toolbarTitleDisplayMode(.inline) }
          .buttonStyle(.borderedProminent)
      }
    } else if !fleet.connected {
      ContentUnavailableView {
        Label("Connect Beszel", systemImage: "shippingbox")
      } description: {
        Text("Add your Beszel hub and an API token in Beszel settings, and its containers show here.")
      } actions: {
        NavigationLink("Connect Beszel") { BeszelView().toolbarTitleDisplayMode(.inline) }
          .buttonStyle(.borderedProminent)
      }
    } else {
      ContentUnavailableView {
        Label("No containers yet", systemImage: "shippingbox")
      } description: {
        Text("Beszel reports no containers across your systems right now.")
      } actions: {
        if let url = fleet.url.flatMap(URL.init(string:)) {
          Button("Open Beszel", systemImage: "safari") { openURL(url) }
            .buttonStyle(.bordered)
        }
      }
    }
  }

  @ViewBuilder
  private func overviewContent(_ overview: ServersOverview) -> some View {
    if overview.systems.isEmpty {
      emptyState(overview).listRowBackground(Color.clear)
    } else {
      if let error = overview.error {
        staleBanner(error).listRowBackground(Palette.panel)
      }

      if let notices = overview.notices, !notices.isEmpty {
        Section {
          ForEach(notices) { notice in
            NavigationLink(value: Route.server(notice.system, notice.name)) {
              Label {
                Text(notice.text).foregroundStyle(Palette.text)
              } icon: {
                Image(systemName: "exclamationmark.triangle.fill")
                  .foregroundStyle(Palette.yellow)
                  .accessibilityHidden(true)
              }
            }
          }
        }
        .listRowBackground(Palette.panel)
      }

      Section {
        ForEach(overview.systems) { system in
          NavigationLink(value: Route.server(system.id, system.name)) {
            ServerCardRow(system: system, range: overview.range ?? range)
          }
          .listRowBackground(Palette.panel)
        }
      } header: {
        subtitle(overview)
      }
    }
  }

  @ViewBuilder
  private func subtitle(_ overview: ServersOverview) -> some View {
    let count = overview.systems.count
    let base = "\(count) \(count == 1 ? "system" : "systems") from Beszel"

    if let updated = overview.readAt.flatMap(ISO8601.date) {
      HStack(spacing: 4) {
        Text("\(base) · updated")
        Text(updated, style: .relative)
        Text("ago")
      }
      .font(.caption)
      .foregroundStyle(Palette.dim)
      .textCase(nil)
    } else {
      Text(base).font(.caption).foregroundStyle(Palette.dim).textCase(nil)
    }
  }

  private func staleBanner(_ error: String) -> some View {
    Section {
      HStack(alignment: .top, spacing: 10) {
        Image(systemName: "exclamationmark.triangle.fill")
          .foregroundStyle(Palette.yellow)
          .accessibilityHidden(true)
        VStack(alignment: .leading, spacing: 6) {
          Text("\(error) These are its last readings.")
            .font(.footnote)
            .foregroundStyle(Palette.text)
          Button("Retry") { Task { await refresh() } }
            .font(.footnote.weight(.medium))
        }
      }
      .padding(.vertical, 2)
    }
  }

  @ViewBuilder
  private func emptyState(_ overview: ServersOverview) -> some View {
    if let error = overview.error {
      ContentUnavailableView {
        Label("Visor can't read Beszel", systemImage: "server.rack")
      } description: {
        Text(error)
      } actions: {
        NavigationLink("Open Beszel Settings") { BeszelView().toolbarTitleDisplayMode(.inline) }
          .buttonStyle(.borderedProminent)
      }
    } else if !overview.connected {
      ContentUnavailableView {
        Label("Connect Beszel", systemImage: "server.rack")
      } description: {
        Text("Add your Beszel hub and an API token in Beszel settings, and its systems show here.")
      } actions: {
        NavigationLink("Connect Beszel") { BeszelView().toolbarTitleDisplayMode(.inline) }
          .buttonStyle(.borderedProminent)
      }
    } else {
      ContentUnavailableView {
        Label("No systems yet", systemImage: "server.rack")
      } description: {
        Text("Beszel is connected but has no systems. Add an agent in Beszel and it shows here.")
      } actions: {
        if let url = overview.url.flatMap(URL.init(string:)) {
          Button("Open Beszel", systemImage: "safari") { openURL(url) }
            .buttonStyle(.bordered)
        }
      }
    }
  }

  private func followSystems() async {
    if range == defaultRange {
      await app.homeSources.followServers()

      return
    }

    await rangedRead.load(app.client) { try await $0.servers(range: range) }
    await rangedRead.poll(app.client, every: .seconds(30)) { try await $0.servers(range: range) }
  }

  private func followFleet() async {
    await fleetRead.load(app.client) { try await $0.containers() }
    await fleetRead.poll(app.client, every: .seconds(30)) { try await $0.containers() }
  }

  private func refresh() async {
    if mode == .containers {
      await fleetRead.load(app.client) { try await $0.containers() }
    } else if range == defaultRange {
      await app.homeSources.loadServers()
    } else {
      await rangedRead.load(app.client) { try await $0.servers(range: range) }
    }
  }
}

private struct ServerCardRow: View {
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
