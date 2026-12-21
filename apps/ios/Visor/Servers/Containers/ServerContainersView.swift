import SwiftUI
import VisorKit

enum ContainerFilter {
  case all, unhealthy, updatable, stopped
}

enum ContainerSort: String, CaseIterable, Identifiable {
  case cpu, memory, network, name, uptime

  var id: String { rawValue }

  var title: String {
    switch self {
    case .cpu: "CPU"
    case .memory: "Memory"
    case .network: "Network"
    case .name: "Name"
    case .uptime: "Uptime"
    }
  }
}

struct ContainerItem: Identifiable, Hashable {
  let systemId: String
  let systemName: String
  let containerId: String?
  let name: String
  let image: String?
  let status: String?
  let health: ContainerHealth
  let ports: String?
  let updatable: Bool
  let cpu: Double
  let memory: Double
  let recv: Double
  let sent: Double

  var id: String { "\(systemId)/\(containerId ?? name)" }

  var ref: String { containerId ?? name }

  var route: Route {
    .container(
      systemId: systemId, systemName: systemName, ref: ref, containerId: containerId, name: name)
  }

  init(systemId: String, systemName: String, container: ServerDetail.Container) {
    self.systemId = systemId
    self.systemName = systemName
    containerId = container.containerId
    name = container.name
    image = container.image
    status = container.status
    health = container.health ?? .none
    ports = container.ports
    updatable = container.updatable == true
    cpu = container.cpu
    memory = container.memory
    recv = container.recv ?? 0
    sent = container.sent ?? 0
  }

  init?(overview container: ServersOverview.Container) {
    guard let system = container.systemId else { return nil }

    systemId = system
    systemName = container.system
    containerId = container.containerId
    name = container.name
    image = container.image
    status = container.status
    health = container.health ?? .none
    ports = container.ports
    updatable = container.updatable == true
    cpu = container.cpu
    memory = container.memory
    recv = container.recv ?? 0
    sent = container.sent ?? 0
  }

  init(fleet: FleetContainer) {
    systemId = fleet.systemId
    systemName = fleet.system
    containerId = fleet.containerId
    name = fleet.name
    image = fleet.image
    status = fleet.status
    health = fleet.health ?? .none
    ports = fleet.ports
    updatable = fleet.updatable == true
    cpu = fleet.cpu
    memory = fleet.memory
    recv = fleet.recv
    sent = fleet.sent
  }

  static func filterAndSort(
    _ items: [ContainerItem], query: String, filter: ContainerFilter, hostId: String?,
    sort: ContainerSort
  ) -> [ContainerItem] {
    let terms = query.trimmingCharacters(in: .whitespacesAndNewlines)
      .lowercased()
      .split(whereSeparator: \.isWhitespace)
      .map(String.init)

    let filtered = items.filter { item in
      if let hostId, item.systemId != hostId { return false }

      switch filter {
      case .all: break
      case .unhealthy: if item.health != .unhealthy { return false }
      case .updatable: if !item.updatable { return false }
      case .stopped: if !ServerText.isContainerStopped(item.status) { return false }
      }

      guard !terms.isEmpty else { return true }

      let haystack = [
        item.name, item.systemName, item.image ?? "", item.ports ?? "", item.status ?? "",
        ServerText.containerHealth(item.health), item.containerId ?? "",
      ]
      .joined(separator: " ")
      .lowercased()

      return terms.allSatisfy { haystack.contains($0) }
    }

    return filtered.sorted { lhs, rhs in
      switch sort {
      case .memory:
        if lhs.memory != rhs.memory { return lhs.memory > rhs.memory }
      case .network:
        let leftNet = lhs.recv + lhs.sent
        let rightNet = rhs.recv + rhs.sent
        if leftNet != rightNet { return leftNet > rightNet }
      case .name:
        if lhs.name != rhs.name {
          return lhs.name.localizedCaseInsensitiveCompare(rhs.name) == .orderedAscending
        }
        return lhs.systemName.localizedCaseInsensitiveCompare(rhs.systemName) == .orderedAscending
      case .uptime:
        let leftUp = ServerText.statusUptimeSeconds(lhs.status)
        let rightUp = ServerText.statusUptimeSeconds(rhs.status)
        if leftUp != rightUp { return leftUp > rightUp }
      case .cpu:
        if lhs.cpu != rhs.cpu { return lhs.cpu > rhs.cpu }
      }

      if lhs.cpu != rhs.cpu { return lhs.cpu > rhs.cpu }

      if lhs.memory != rhs.memory { return lhs.memory > rhs.memory }

      return lhs.name.localizedCaseInsensitiveCompare(rhs.name) == .orderedAscending
    }
  }
}

struct ContainerNarrowing {
  var query = ""
  var filter: ContainerFilter = .all
  var sort: ContainerSort = .cpu
  var hostId: String?

  var narrows: Bool { !query.isEmpty || filter != .all || sort != .cpu }

  func apply(_ items: [ContainerItem]) -> [ContainerItem] {
    ContainerItem.filterAndSort(items, query: query, filter: filter, hostId: hostId, sort: sort)
  }
}

struct ContainerFilterBar: View {
  @Binding var narrowing: ContainerNarrowing
  let items: [ContainerItem]
  var hosts: [ContainerSystemRef] = []

  var body: some View {
    let unhealthyCount = items.filter { $0.health == .unhealthy }.count
    let updatableCount = items.filter(\.updatable).count
    let stoppedCount = items.filter { ServerText.isContainerStopped($0.status) }.count

    VStack(alignment: .leading, spacing: 10) {
      HStack(spacing: 8) {
        Image(systemName: "magnifyingglass")
          .font(.footnote)
          .foregroundStyle(Palette.dim)
          .accessibilityHidden(true)
        TextField("Filter containers, images, ports…", text: $narrowing.query)
          .verbatimInput()
          .font(.subheadline)
        if !narrowing.query.isEmpty {
          Button("Clear", systemImage: "xmark.circle.fill") { narrowing.query = "" }
            .labelStyle(.iconOnly)
            .foregroundStyle(Palette.dim)
            .buttonStyle(.plain)
        }
      }
      .padding(.horizontal, 10)
      .padding(.vertical, 8)
      .background(Palette.panelDark, in: RoundedRectangle(cornerRadius: 10, style: .continuous))

      ScrollView(.horizontal) {
        HStack(spacing: 8) {
          Menu {
            Picker("Sort", selection: $narrowing.sort) {
              ForEach(ContainerSort.allCases) { option in
                Text(option.title).tag(option)
              }
            }
          } label: {
            Label("Sort: \(narrowing.sort.title)", systemImage: "arrow.up.arrow.down")
              .font(.caption.weight(.medium))
              .foregroundStyle(Palette.text)
              .padding(.horizontal, 10)
              .padding(.vertical, 6)
              .background(Palette.panelDark, in: Capsule())
          }

          if hosts.count > 1 {
            Menu {
              Button("All hosts") { narrowing.hostId = nil }
              ForEach(hosts) { host in
                Button(host.name) { narrowing.hostId = host.id }
              }
            } label: {
              let label = hosts.first { $0.id == narrowing.hostId }?.name ?? "All hosts"
              Label(label, systemImage: "server.rack")
                .font(.caption.weight(.medium))
                .foregroundStyle(narrowing.hostId == nil ? Palette.text : Palette.accent)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(Palette.panelDark, in: Capsule())
            }
          }

          if unhealthyCount > 0 || updatableCount > 0 || stoppedCount > 0 {
            filterChip(.all, label: "All (\(items.count))")
          }

          if unhealthyCount > 0 {
            filterChip(.unhealthy, label: "Unhealthy (\(unhealthyCount))", danger: true)
          }

          if updatableCount > 0 {
            filterChip(.updatable, label: "Updates (\(updatableCount))")
          }

          if stoppedCount > 0 {
            filterChip(.stopped, label: "Stopped (\(stoppedCount))")
          }
        }
      }
      .scrollIndicators(.hidden)
      .scrollEdgeFades(.horizontal)
    }
    .padding(.vertical, 2)
  }

  private func filterChip(_ choice: ContainerFilter, label: String, danger: Bool = false) -> some View {
    let active = narrowing.filter == choice
    let tint: Color = danger ? Palette.red : Palette.accent

    return Button(label) {
      narrowing.filter = active && choice != .all ? .all : choice
    }
    .font(.caption.weight(.medium))
    .foregroundStyle(active ? tint : (danger ? Palette.red : Palette.muted))
    .padding(.horizontal, 10)
    .padding(.vertical, 6)
    .background(active ? tint.opacity(0.14) : Palette.panelDark, in: Capsule())
    .buttonStyle(.plain)
  }
}

struct ServerContainerRow: View {
  let item: ContainerItem
  let busiest: Double
  var showHost = false

  private var cpuShare: Double {
    min(1, max(0.02, item.cpu / max(busiest, 1)))
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(alignment: .firstTextBaseline, spacing: 7) {
        Circle()
          .fill(ServerState.healthColor(item.health))
          .frame(width: 7, height: 7)
          .accessibilityLabel(ServerText.containerHealth(item.health))

        Text(item.name)
          .font(.mono(13, weight: .medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)

        if item.updatable {
          Image(systemName: "arrow.up.circle.fill")
            .font(.caption)
            .foregroundStyle(Palette.teal)
            .accessibilityLabel("Image update available")
        }

        Spacer(minLength: 4)

        Text(ServerText.bytes(item.memory))
          .font(.mono(12))
          .foregroundStyle(Palette.muted)
      }

      if showHost || item.status != nil || item.image != nil {
        HStack(spacing: 6) {
          if showHost {
            Text(item.systemName)
              .font(.caption2.weight(.medium))
              .foregroundStyle(Palette.text)
              .padding(.horizontal, 6)
              .padding(.vertical, 2)
              .background(Palette.panelDark, in: Capsule())
          }

          if let status = item.status, !status.isEmpty {
            Text(status)
              .font(.caption)
              .foregroundStyle(item.health == .unhealthy ? Palette.red : Palette.muted)
              .lineLimit(1)
          }

          if let image = item.image, !image.isEmpty {
            Text(ServerText.shortImage(image))
              .font(.mono(10))
              .foregroundStyle(Palette.dim)
              .lineLimit(1)
          }
        }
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

        Text(ServerText.containerCPU(item.cpu))
          .font(.mono(11))
          .foregroundStyle(Palette.text)
          .monospacedDigit()
          .frame(width: 42, alignment: .trailing)

        Text("↓ \(ServerText.rate(item.recv))  ↑ \(ServerText.rate(item.sent))")
          .font(.mono(11))
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
      }

      if let ports = item.ports, !ports.isEmpty {
        Text("Ports \(ports)")
          .font(.mono(10))
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
      }
    }
    .padding(.vertical, 3)
  }
}
