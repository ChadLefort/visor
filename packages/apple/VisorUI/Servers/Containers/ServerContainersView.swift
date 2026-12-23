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
