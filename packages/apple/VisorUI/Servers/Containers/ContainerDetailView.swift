import SwiftUI
import VisorKit

private enum ContainerTab: String, CaseIterable, Identifiable {
  case metrics, logs, inspect

  var id: String { rawValue }

  var title: String {
    switch self {
    case .metrics: "Metrics"
    case .logs: "Logs"
    case .inspect: "Inspect"
    }
  }
}

struct ContainerDetailView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  let systemId: String
  let systemName: String
  let ref: String
  let containerId: String?
  let name: String

  @State private var tab: ContainerTab = .metrics
  @State private var range = ServerRanges.all.first ?? "1h"
  @State private var detailRead = Resource<ContainerDetail>()
  @State private var logsRead = Resource<ContainerLogs>()
  @State private var inspectRead = Resource<ContainerInspect>()

  private var resolvedId: String? { detailRead.value?.container.containerId ?? containerId }

  var body: some View {
    screen
      .task(id: range) { await followDetail() }
      .task(id: tab) { await loadTab() }
  }

  #if os(macOS)
    private var screen: some View {
      DeskSheet(detailRead.value?.container.name ?? name, subtitle: subtitle, width: 640) {
        if let detail = detailRead.value { ContainerSummary(detail: detail) }

        DeskSegments(
          label: "Container views", selection: $tab, choices: ContainerTab.allCases.map { ($0, $0.title) })

        ScrollView {
          Form { sections }.formStyle(SheetForm()).frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollEdgeFades()
        .ringRefreshable { await refreshActive() }
        .frame(height: 340)
      }
    }

    private var subtitle: String {
      let container = detailRead.value?.container

      return [
        detailRead.value?.system.name ?? systemName, container?.status, container?.image.map(ServerText.shortImage),
      ]
      .compactMap(\.self).filter { !$0.isEmpty }.joined(separator: " · ")
    }
  #else
    private var screen: some View {
      List {
        if let detail = detailRead.value {
          ContainerHeaderSection(systemId: systemId, detail: detail)
        }

        sections
      }
      .listScreen()
      .pageTitle(
        detailRead.value?.container.name ?? name,
        subtitle: detailRead.value?.system.name ?? systemName
      )
      .pinnedBar(.top) {
        Picker("View", selection: $tab) {
          ForEach(ContainerTab.allCases) { item in
            Text(item.title).tag(item)
          }
        }
        .segmentedTabs(tab)
      }
      .ringRefreshable { await refreshActive() }
    }
  #endif

  @ViewBuilder private var sections: some View {
    switch tab {
    case .metrics:
      ContainerMetricsSections(range: $range, detailRead: detailRead)
    case .logs:
      ContainerLogsSections(hasId: resolvedId != nil, logsRead: logsRead)
    case .inspect:
      ContainerInspectSections(hasId: resolvedId != nil, inspectRead: inspectRead)
    }
  }

  private func followDetail() async {
    await detailRead.load(app.client) {
      try await $0.containerDetail(system: systemId, container: ref, range: range)
    }
    await detailRead.poll(app.client, every: ServerText.poll, seen: window.seen) {
      try await $0.containerDetail(system: systemId, container: ref, range: range)
    }
  }

  private func loadTab() async {
    guard let id = resolvedId else { return }

    switch tab {
    case .metrics: break
    case .logs:
      if logsRead.value == nil {
        await logsRead.load(app.client) { try await $0.containerLogs(system: systemId, container: id) }
      }
    case .inspect:
      if inspectRead.value == nil {
        await inspectRead.load(app.client) { try await $0.containerInfo(system: systemId, container: id) }
      }
    }
  }

  private func refreshActive() async {
    switch tab {
    case .metrics:
      await detailRead.load(app.client) {
        try await $0.containerDetail(system: systemId, container: ref, range: range)
      }
    case .logs:
      if let id = resolvedId {
        await logsRead.load(app.client) { try await $0.containerLogs(system: systemId, container: id) }
      }
    case .inspect:
      if let id = resolvedId {
        await inspectRead.load(app.client) { try await $0.containerInfo(system: systemId, container: id) }
      }
    }
  }
}

private struct ContainerPills: View {
  let container: ServerDetail.Container

  var body: some View {
    let health = container.health ?? .none

    if health != .none {
      HStack(spacing: 5) {
        Circle().fill(ServerState.healthColor(health)).frame(width: 7, height: 7)
        Text(ServerText.containerHealth(health))
          .font(ServerType.detail.weight(.medium))
          .foregroundStyle(ServerState.healthColor(health))
      }
      .padding(.horizontal, 9)
      .padding(.vertical, 4)
      .background(ServerState.healthPillBackground(health), in: Capsule())
    }

    if container.updatable == true {
      Label("Update", systemImage: "arrow.up.circle.fill")
        .font(ServerType.detail.weight(.medium))
        .foregroundStyle(Palette.teal)
        .padding(.horizontal, 9)
        .padding(.vertical, 4)
        .background(Palette.teal.opacity(0.14), in: Capsule())
    }
  }
}

private struct ContainerStats: View {
  let container: ServerDetail.Container

  var body: some View {
    statCell(label: "CPU", value: ServerText.containerCPU(container.cpu))
    statCell(label: "Memory", value: ServerText.bytes(container.memory))
    statCell(
      label: "Network",
      value: "↓ \(ServerText.rate(container.recv ?? 0))  ↑ \(ServerText.rate(container.sent ?? 0))")
  }

  private func statCell(label: String, value: String) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(label).font(ServerType.small).foregroundStyle(Palette.dim)
      Text(value).font(ServerType.reading()).foregroundStyle(Palette.text).lineLimit(1)
    }
  }
}

#if os(macOS)
  private struct ContainerSummary: View {
    let detail: ContainerDetail

    var body: some View {
      let container = detail.container
      let health = container.health ?? .none

      if health != .none || container.updatable == true {
        HStack(spacing: Space.xs) { ContainerPills(container: container) }
      }

      HStack(alignment: .top, spacing: Space.xl) {
        ContainerStats(container: container)

        if let ports = container.ports, !ports.isEmpty {
          VStack(alignment: .leading, spacing: 2) {
            Text("Ports").font(ServerType.small).foregroundStyle(Palette.dim)
            Text(ports).font(ServerType.code).foregroundStyle(Palette.text).textSelection(.enabled)
          }
        }
      }
    }
  }
#else
  private struct ContainerHeaderSection: View {
    let systemId: String
    let detail: ContainerDetail

    var body: some View {
      let container = detail.container

      Section {
        VStack(alignment: .leading, spacing: 10) {
          HStack(spacing: 8) {
            ContainerPills(container: container)

            Spacer(minLength: 0)

            NavigationLink(value: Route.server(systemId, detail.system.name)) {
              Label(detail.system.name, systemImage: "server.rack")
                .font(ServerType.detail.weight(.medium))
                .foregroundStyle(Palette.accent)
            }
            .buttonStyle(.plain)
          }

          if let status = container.status, !status.isEmpty {
            Text(status).font(ServerType.note).foregroundStyle(Palette.muted)
          }

          if let image = container.image, !image.isEmpty {
            Text(ServerText.shortImage(image))
              .font(ServerType.code)
              .foregroundStyle(Palette.dim)
              .textSelection(.enabled)
          }

          HStack(spacing: 16) { ContainerStats(container: container) }

          if let ports = container.ports, !ports.isEmpty {
            Text("Ports: \(ports)").font(ServerType.code).foregroundStyle(Palette.dim)
          }
        }
        .padding(.vertical, 2)
      }
      .listRowBackground(Palette.panel)
    }
  }
#endif

private struct ContainerMetricsSections: View {
  @Binding var range: String
  let detailRead: Resource<ContainerDetail>

  var body: some View {
    Section {
      #if canImport(UIKit)
        Picker("Range", selection: $range) {
          ForEach(ServerRanges.all, id: \.self) { Text($0).tag($0) }
        }
        .pickerStyle(.segmented)
      #else
        DeskSegments(label: "Range", selection: $range, choices: ServerRanges.all.map { ($0, ServerRanges.label($0)) })
      #endif
    }
    .listRowBackground(Palette.panel)

    if let detail = detailRead.value {
      let series = detail.series
      let shortRange = ServerRanges.isShort(detail.range ?? range)
      let cpuPeak = max(10, series.cpu.max() ?? 0)
      let cpuCeiling: Double =
        cpuPeak <= 10 ? 10 : cpuPeak <= 25 ? 25 : cpuPeak <= 50 ? 50 : ceil(cpuPeak / 20) * 20
      let memCeiling = ServerText.niceBytes(max(detail.container.memory, series.memory.max() ?? 0))
      let netCeiling = ServerText.niceBytes(
        max(detail.container.recv ?? 0, detail.container.sent ?? 0, series.recv.max() ?? 0, series.sent.max() ?? 0))

      Section {
        ServerLineChart(
          title: "CPU",
          now: ServerText.containerCPU(detail.container.cpu),
          timestamps: series.at,
          series: [ServerChartSeries(name: "CPU", color: ServerState.seriesFirst, values: series.cpu)],
          ceiling: cpuCeiling,
          shortRange: shortRange,
          format: ServerText.percent)
      }
      .listRowBackground(Palette.panel)

      Section {
        ServerLineChart(
          title: "Memory",
          now: ServerText.bytes(detail.container.memory),
          timestamps: series.at,
          series: [ServerChartSeries(name: "Memory", color: ServerState.seriesFirst, values: series.memory)],
          ceiling: memCeiling,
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
          ceiling: netCeiling,
          shortRange: shortRange,
          format: ServerText.rate)
      }
      .listRowBackground(Palette.panel)
    } else if let problem = detailRead.problem {
      Section {
        Text(problem).foregroundStyle(Palette.red)
      }
      .listRowBackground(Palette.panel)
    } else {
      Section {
        HStack(spacing: 10) {
          LoadingRing(size: .small)
          Text("Loading metrics…").font(ServerType.note).foregroundStyle(Palette.muted)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 20)
      }
      .listRowBackground(Palette.panel)
    }
  }
}

private struct ContainerLogsSections: View {
  let hasId: Bool
  let logsRead: Resource<ContainerLogs>
  @State private var logFilter = ""
  @State private var showTimestamps = true
  @State private var copied = false

  var body: some View {
    if !hasId {
      Section {
        ContentUnavailableView(
          "Logs unavailable", systemImage: "doc.text",
          description: Text("Update your Beszel hub and agent to view container logs."))
      }
      .listRowBackground(Color.clear)
    } else if let logs = logsRead.value {
      if !logs.available {
        Section {
          ContentUnavailableView(
            "Logs unavailable", systemImage: "doc.text",
            description: Text(logs.reason ?? "Beszel did not return logs for this container."))
        }
        .listRowBackground(Color.clear)
      } else {
        logsContent(logs.logs)
      }
    } else if let problem = logsRead.problem {
      Section {
        Text(problem).foregroundStyle(Palette.red)
      }
      .listRowBackground(Palette.panel)
    } else {
      Section {
        HStack(spacing: 10) {
          LoadingRing(size: .small)
          Text("Loading logs…").font(ServerType.note).foregroundStyle(Palette.muted)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 20)
      }
      .listRowBackground(Palette.panel)
    }
  }

  @ViewBuilder
  private func logsContent(_ raw: String) -> some View {
    let lines = filteredLogs(raw)

    Section {
      #if os(macOS)
        HStack(spacing: Space.sm) {
          DeskSearchField(prompt: "Filter log lines…", text: $logFilter)
          Spacer(minLength: Space.sm)
          Toggle("Timestamps", isOn: $showTimestamps).toggleStyle(BoardChipToggleStyle())
          copyButton(lines)
        }
      #else
        VStack(alignment: .leading, spacing: 10) {
          HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").font(ServerType.note).foregroundStyle(Palette.dim)
            TextField("Filter log lines…", text: $logFilter)
              .verbatimInput()
              .font(ServerType.label)
          }
          .padding(.horizontal, 10)
          .padding(.vertical, 8)
          .background(Palette.panelDark, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

          HStack(spacing: 12) {
            Toggle("Timestamps", isOn: $showTimestamps)
              .toggleStyle(.button)
              .font(ServerType.detail)

            Spacer()

            copyButton(lines).font(ServerType.detail).serversButton()
          }
        }
      #endif
    }
    .listRowBackground(Palette.panel)

    Section {
      if lines.isEmpty {
        Text(logFilter.isEmpty ? "No log output yet." : "No matching log lines.")
          .font(ServerType.note)
          .foregroundStyle(Palette.dim)
      } else {
        Text(lines.joined(separator: "\n"))
          .font(ServerType.code)
          .foregroundStyle(Palette.text)
          .textSelection(.enabled)
          .frame(maxWidth: .infinity, alignment: .leading)
      }
    }
    .listRowBackground(Palette.panelDark)
  }

  private func copyButton(_ lines: [String]) -> some View {
    Button(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc") {
      Clipboard.copy(lines.joined(separator: "\n"))
      copied = true
      Task {
        try? await Task.sleep(for: .seconds(1.5))
        copied = false
      }
    }
  }

  private func filteredLogs(_ raw: String) -> [String] {
    guard !raw.isEmpty else { return [] }

    let needle = logFilter.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    return raw.split(separator: "\n", omittingEmptySubsequences: false).compactMap { line in
      let text = showTimestamps ? String(line) : stripTimestamp(String(line))

      if !needle.isEmpty && !text.lowercased().contains(needle) { return nil }

      return text
    }
  }

  private func stripTimestamp(_ line: String) -> String {
    guard let space = line.firstIndex(of: " "), line.prefix(4).allSatisfy(\.isNumber), line.contains("T")
    else { return line }

    return String(line[line.index(after: space)...])
  }
}

private struct ContainerInspectSections: View {
  let hasId: Bool
  let inspectRead: Resource<ContainerInspect>

  var body: some View {
    if !hasId {
      Section {
        ContentUnavailableView(
          "Inspect unavailable", systemImage: "info.circle",
          description: Text("Update your Beszel hub and agent to inspect containers."))
      }
      .listRowBackground(Color.clear)
    } else if let inspect = inspectRead.value {
      if !inspect.available || inspect.info == nil {
        Section {
          ContentUnavailableView(
            "Inspect unavailable", systemImage: "info.circle",
            description: Text(inspect.reason ?? "Beszel did not return inspect details."))
        }
        .listRowBackground(Color.clear)
      } else if let info = inspect.info {
        infoSections(info)
      }
    } else if let problem = inspectRead.problem {
      Section {
        Text(problem).foregroundStyle(Palette.red)
      }
      .listRowBackground(Palette.panel)
    } else {
      Section {
        HStack(spacing: 10) {
          LoadingRing(size: .small)
          Text("Loading inspect details…").font(ServerType.note).foregroundStyle(Palette.muted)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 20)
      }
      .listRowBackground(Palette.panel)
    }
  }

  @ViewBuilder
  private func infoSections(_ info: ContainerInspect.Info) -> some View {
    let command = ((info.entrypoint ?? []) + (info.command ?? [])).joined(separator: " ")

    Section("Runtime") {
      inspectRow("Container ID", info.id, mono: true)
      if let image = info.image { inspectRow("Image", image, mono: true) }
      if let state = info.state?.status { inspectRow("State", state) }
      if let health = info.state?.health { inspectRow("Health", health) }
      if let restarts = info.state?.restartCount { inspectRow("Restarts", "\(restarts)") }
      if let policy = info.restartPolicy?.name { inspectRow("Restart policy", policy, mono: true) }
      if let platform = info.platform { inspectRow("Platform", platform, mono: true) }
      if let user = info.user { inspectRow("User", user, mono: true) }
      if let workDir = info.workingDir { inspectRow("Working dir", workDir, mono: true) }
      if let netMode = info.networkMode { inspectRow("Network mode", netMode, mono: true) }
      if !command.isEmpty { inspectRow("Command", command, mono: true) }
    }
    .listRowBackground(Palette.panel)

    if let compose = info.compose {
      Section("Docker Compose") {
        if let project = compose.project { inspectRow("Project", project, mono: true) }
        if let service = compose.service { inspectRow("Service", service, mono: true) }
        if let dir = compose.workingDir { inspectRow("Directory", dir, mono: true) }
      }
      .listRowBackground(Palette.panel)
    }

    if !info.ports.isEmpty {
      Section("Ports") {
        ForEach(info.ports) { port in
          let text: String =
            if let hostPort = port.hostPort {
              "\(port.hostIp.flatMap { $0 == "0.0.0.0" ? nil : "\($0):" } ?? "")\(hostPort) → \(port.containerPort)"
            } else {
              port.containerPort
            }
          Text(text).font(ServerType.legend).foregroundStyle(Palette.text)
        }
      }
      .listRowBackground(Palette.panel)
    }

    if !info.networks.isEmpty {
      Section("Networks") {
        ForEach(info.networks) { network in
          let detail = [network.ipAddress, network.gateway.map { "gw \($0)" }]
            .compactMap { $0 }
            .joined(separator: " · ")
          inspectRow(network.name, detail.isEmpty ? "Connected" : detail, mono: true)
        }
      }
      .listRowBackground(Palette.panel)
    }

    if !info.mounts.isEmpty {
      Section("Mounts") {
        ForEach(info.mounts) { mount in
          VStack(alignment: .leading, spacing: 3) {
            Text(mount.source.map { "\($0) → \(mount.destination)" } ?? mount.destination)
              .font(ServerType.code)
              .foregroundStyle(Palette.text)
              .textSelection(.enabled)
            let meta = [mount.type, mount.rw.map { $0 ? "rw" : "ro" }].compactMap { $0 }.joined(separator: " · ")
            if !meta.isEmpty {
              Text(meta).font(ServerType.small).foregroundStyle(Palette.dim)
            }
          }
          .padding(.vertical, 2)
        }
      }
      .listRowBackground(Palette.panel)
    }
  }

  private func inspectRow(_ label: String, _ value: String, mono: Bool = false) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 12) {
      Text(label).font(ServerType.note).foregroundStyle(Palette.dim)
      Spacer(minLength: 8)
      Text(value)
        .font(mono ? ServerType.legend : ServerType.note)
        .foregroundStyle(Palette.text)
        .multilineTextAlignment(.trailing)
        .textSelection(.enabled)
    }
  }
}
