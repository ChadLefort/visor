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
    // oxlint-disable-next-line visor/comments -- the forecast's wire format
    /// Chance of rain or snow, percent.
    public let precipitation: Double?

    public var id: String { at }
    public var date: Date? { ISO8601.date(at) }
  }

  public struct Day: Decodable, Sendable, Hashable, Identifiable {
    // oxlint-disable-next-line visor/comments -- the forecast's wire format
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
