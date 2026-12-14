import Foundation

public struct Forecast: Decodable, Sendable, Hashable {
  public struct Now: Decodable, Sendable, Hashable {
    public let temperature: Double
    public let unit: String
    public let condition: String
    public let high: Double?
    public let low: Double?
    public let apparent: Double?
    public let humidity: Double?
    public let windSpeed: Double?
    public let windUnit: String?
    public let uv: Double?

    public init(reading: HomeWeather) {
      temperature = reading.temperature
      unit = reading.unit
      condition = reading.condition
      high = nil
      low = nil
      apparent = nil
      humidity = nil
      windSpeed = nil
      windUnit = nil
      uv = nil
    }
  }

  public struct Hour: Decodable, Sendable, Hashable, Identifiable {
    public let at: String
    public let temperature: Double
    public let condition: String
    /// Chance of rain or snow, percent.
    public let precipitation: Double?

    public var id: String { at }
    public var date: Date? { ISO8601.date(at) }
  }

  public struct Day: Decodable, Sendable, Hashable, Identifiable {
    /// Local date, `YYYY-MM-DD`.
    public let date: String
    public let high: Double
    public let low: Double?
    public let condition: String
    public let precipitation: Double?

    public var id: String { date }

    public var day: Date? { ISO8601.day(date) }
  }

  public let now: Now?
  public let hourly: [Hour]
  public let daily: [Day]
}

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
    /// Epoch milliseconds, oldest first; one entry per record in every list.
    public let at: [Double]
    public let cpu: [Double]
    /// Bytes in use.
    public let memory: [Double]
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

extension VisorClient {
  public func servers(range: String = ServerRanges.overview.first ?? "1h") async throws -> ServersOverview {
    try await get(Self.path("/api/servers", ["range": range]))
  }

  public func server(_ id: String, range: String) async throws -> ServerDetail {
    try await get(Self.path("/api/servers/\(Self.escape(id))", ["range": range]))
  }
}
