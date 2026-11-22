import Foundation

/// Home Assistant's forecast, `FrameForecastSchema`: the weather now, the next hours and days.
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

    /// The weather line's reading, when the forecast has none of its own.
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

/// Where Beszel says a system stands; anything a newer server adds reads as pending.
public enum ServerStatus: String, OpenEnum, Sendable, CaseIterable {
  case up, down, paused, pending

  public init(unknown: String) { self = .pending }
}

/// Beszel's systems and their busiest containers, `ServersOverviewSchema`.
public struct ServersOverview: Decodable, Sendable, Hashable {
  public struct System: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    public let name: String
    public let status: ServerStatus
    public let cpu: Double
    public let memoryPercent: Double
    public let diskPercent: Double
    /// Seconds since it booted.
    public let uptime: Double?
    /// CPU over the last hour, as `[epochMs, percent]`; the overview has it, a system's page doesn't.
    public let spark: [[Double]]?
  }

  public struct Container: Decodable, Sendable, Hashable, Identifiable {
    public let name: String
    public let cpu: Double
    /// Bytes in use.
    public let memory: Double
    public let system: String

    public var id: String { system + "/" + name }
  }

  public let connected: Bool
  public let error: String?
  public let url: String?
  public let systems: [System]
  public let containers: [Container]?
}

/// One Beszel system's page, `ServerDetailSchema`: its readings over a range and its containers.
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
  }

  public struct Container: Decodable, Sendable, Hashable, Identifiable {
    public let name: String
    public let cpu: Double
    public let memory: Double

    public var id: String { name }
  }

  public let url: String
  public let system: ServersOverview.System
  public let series: Series
  public let containers: [Container]
}

extension VisorClient {
  /// Beszel's systems, each with its CPU over the shortest range.
  public func servers() async throws -> ServersOverview {
    try await get(Self.path("/api/servers", ["range": ServerRanges.all.first ?? "1h"]))
  }

  /// One of Beszel's systems over a range, like `1h`.
  public func server(_ id: String, range: String) async throws -> ServerDetail {
    try await get(Self.path("/api/servers/\(Self.escape(id))", ["range": range]))
  }
}
