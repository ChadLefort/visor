import SwiftUI
import VisorKit

struct ServersView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  @State private var range = ServerRanges.overview.first ?? "1h"
  @State private var rangedRead = Resource<ServersOverview>()

  private var defaultRange: String { ServerRanges.overview.first ?? "1h" }

  private var activeRead: Resource<ServersOverview> {
    range == defaultRange ? app.homeSources.serversRead : rangedRead
  }

  private var overview: ServersOverview? {
    range == defaultRange ? app.homeSources.servers : (rangedRead.value ?? app.homeSources.servers)
  }

  var body: some View {
    List {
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
    .listScreen()
    .pageTitle("Servers")
    .pinnedBar(.top) {
      Picker("Range", selection: $range) {
        ForEach(ServerRanges.overview, id: \.self) { Text($0).tag($0) }
      }
      .segmentedTabs(range)
    }
    .toolbar {
      if let url = overview?.url.flatMap(URL.init(string:)) {
        ToolbarItem(placement: .topBarTrailing) {
          Button("Open Beszel", systemImage: "safari") { openURL(url) }
        }
      }
    }
    .overlay { ResourceStatus(resource: activeRead, failure: "Can't read the servers", ghosted: true) }
    .task(id: range) { await follow() }
    .ringRefreshable { await refresh() }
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

  private func follow() async {
    if range == defaultRange {
      await app.homeSources.followServers()

      return
    }

    await rangedRead.load(app.client) { try await $0.servers(range: range) }
    await rangedRead.poll(app.client, every: .seconds(30)) { try await $0.servers(range: range) }
  }

  private func refresh() async {
    if range == defaultRange {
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
      temperature: system.temperature, containers: system.containers, load: system.load)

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

    return VStack(alignment: .leading, spacing: 8) {
      Divider().overlay(Palette.borderSubtle)
      Text(parts.joined(separator: " · "))
        .font(.mono(11))
        .foregroundStyle(Palette.muted)
        .lineLimit(2)
    }
  }
}
