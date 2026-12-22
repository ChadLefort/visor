import Foundation

public enum ServerStatus: String, OpenEnum, Sendable, CaseIterable {
  case up, down, paused, pending

  public init(unknown: String) { self = .pending }
}

public enum ContainerHealth: String, OpenEnum, Sendable, CaseIterable {
  case none, starting, healthy, unhealthy

  public init(unknown: String) { self = .none }
}

public struct ServersOverview: Decodable, Sendable, Hashable {
  public struct Usage: Decodable, Sendable, Hashable {
    public let used: Double
    public let total: Double

    public init(used: Double, total: Double) {
      self.used = used
      self.total = total
    }
  }

  public struct Rate: Decodable, Sendable, Hashable {
    public let recv: Double
    public let sent: Double

    public init(recv: Double, sent: Double) {
      self.recv = recv
      self.sent = sent
    }
  }

  public struct Disk: Decodable, Sendable, Hashable, Identifiable {
    public let name: String
    public let percent: Double
    public let used: Double?
    public let total: Double?
    public let read: Double?
    public let write: Double?

    public var id: String { name }

    public var usage: Usage? {
      guard let used, let total, total > 0 else { return nil }

      return Usage(used: used, total: total)
    }
  }

  public struct Temperature: Decodable, Sendable, Hashable, Identifiable {
    public let name: String
    public let celsius: Double

    public var id: String { name }

    public init(name: String, celsius: Double) {
      self.name = name
      self.celsius = celsius
    }
  }

  public struct GPU: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    public let name: String
    public let usage: Double
    public let memory: Usage?
    public let power: Double?
  }

  public struct Services: Decodable, Sendable, Hashable {
    public let total: Int
    public let failed: Int
  }

  public struct Updates: Decodable, Sendable, Hashable {
    public let total: Int
    public let security: Int?
  }

  public struct System: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    public let name: String
    public let status: ServerStatus
    public let cpu: Double
    public let load: [Double]?
    public let cores: Int?
    public let memoryPercent: Double
    public let memory: Usage?
    public let memoryCache: Double?
    public let swap: Usage?
    public let diskPercent: Double
    public let disk: Usage?
    public let disks: [Disk]?
    public let network: Rate?
    public let temperature: Double?
    public let temperatures: [Temperature]?
    public let gpus: [GPU]?
    public let containers: Int?
    public let unhealthyContainers: Int?
    public let updatableContainers: Int?
    public let podman: Bool?
    public let services: Services?
    public let updates: Updates?
    public let hostname: String?
    public let kernel: String?
    public let arch: String?
    public let os: String?
    public let cpuModel: String?
    public let agent: String?
    // oxlint-disable-next-line visor/comments -- the unit Beszel's readings arrive in
    /// Seconds since it booted.
    public let uptime: Double?
    public let spark: [[Double]]?
  }

  public struct Container: Decodable, Sendable, Hashable, Identifiable {
    public let containerId: String?
    public let name: String
    public let image: String?
    public let status: String?
    public let health: ContainerHealth?
    public let ports: String?
    public let updatable: Bool?
    public let updatedAt: String?
    public let cpu: Double
    // oxlint-disable-next-line visor/comments -- the unit Beszel's readings arrive in
    /// Bytes in use.
    public let memory: Double
    public let recv: Double?
    public let sent: Double?
    public let system: String
    public let systemId: String?

    public var id: String { "\(systemId ?? system)/\(containerId ?? name)" }

    enum CodingKeys: String, CodingKey {
      case containerId = "id"
      case name, image, status, health, ports, updatable, updatedAt
      case cpu, memory, recv, sent, system, systemId
    }
  }

  public struct Notice: Decodable, Sendable, Hashable, Identifiable {
    public let system: String
    public let name: String
    public let text: String

    public var id: String { text }
  }

  public let connected: Bool
  public let error: String?
  public let url: String?
  public let readAt: String?
  public let range: String?
  public let systems: [System]
  // oxlint-disable-next-line visor/comments -- older servers omit notices
  /// Nil from a Visor older than the server-worded warnings.
  public let notices: [Notice]?
  public let containers: [Container]?
}

public struct ServerDetail: Decodable, Sendable, Hashable {
  public struct Series: Decodable, Sendable, Hashable {
    // oxlint-disable-next-line visor/comments -- the unit Beszel's readings arrive in
    /// Epoch milliseconds, oldest first; one entry per record in every list.
    public let at: [Double]
    public let cpu: [Double]
    // oxlint-disable-next-line visor/comments -- the unit Beszel's readings arrive in
    /// Bytes in use.
    public let memory: [Double]
    // oxlint-disable-next-line visor/comments -- the unit Beszel's readings arrive in
    /// Bytes a second.
    public let recv: [Double]
    public let sent: [Double]
    public let read: [Double]
    public let write: [Double]
    public let temperature: [Double]?
    public let gpu: [Double]?
    public let load: [Double]?
  }

  public struct Container: Decodable, Sendable, Hashable, Identifiable {
    public let containerId: String?
    public let name: String
    public let image: String?
    public let status: String?
    public let health: ContainerHealth?
    public let ports: String?
    public let updatable: Bool?
    public let updatedAt: String?
    public let cpu: Double
    public let memory: Double
    public let recv: Double?
    public let sent: Double?

    public var id: String { containerId ?? name }

    enum CodingKeys: String, CodingKey {
      case containerId = "id"
      case name, image, status, health, ports, updatable, updatedAt
      case cpu, memory, recv, sent
    }
  }

  public let url: String
  public let readAt: String?
  public let range: String?
  public let system: ServersOverview.System
  public let series: Series
  public let containers: [Container]
  public let containerSeries: ContainerHistory?
}
