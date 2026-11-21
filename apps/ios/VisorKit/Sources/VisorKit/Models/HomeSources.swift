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
    public var date: Date? { Date(iso: at) }
  }

  public struct Day: Decodable, Sendable, Hashable, Identifiable {
    /// Local date, `YYYY-MM-DD`.
    public let date: String
    public let high: Double
    public let low: Double?
    public let condition: String
    public let precipitation: Double?

    public var id: String { date }

    public var day: Date? {
      let parts = date.split(separator: "-").compactMap { Int($0) }

      guard parts.count == 3 else { return nil }

      return Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }
  }

  public let now: Now?
  public let hourly: [Hour]
  public let daily: [Day]
}

/// Beszel's systems and their busiest containers, `ServersOverviewSchema`.
public struct ServersOverview: Decodable, Sendable, Hashable {
  public struct System: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    public let name: String
    /// up, down, paused or pending.
    public let status: String
    public let cpu: Double
    public let memoryPercent: Double
    public let diskPercent: Double
    /// Seconds since it booted.
    public let uptime: Double?
    /// CPU over the last hour, as `[epochMs, percent]`.
    public let spark: [[Double]]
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
  public let systems: [System]
  public let containers: [Container]?
}
