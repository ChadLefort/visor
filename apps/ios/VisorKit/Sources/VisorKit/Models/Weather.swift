import Foundation

/// The weather now, from Home Assistant through `GET /api/home-assistant/weather`.
public struct HomeWeather: Decodable, Sendable, Hashable {
  public let temperature: Double
  public let unit: String
  /// Home Assistant's condition, like `rainy` or `partlycloudy`.
  public let condition: String

  /// "66° and rainy", as Home's greeting says it.
  public var line: String {
    "\(Int(temperature.rounded()))° and \(words)"
  }

  public var words: String { Self.words(condition) }

  /// As the web's `weatherWords` says it: a condition Home Assistant added since reads as it's spelled.
  public static func words(_ condition: String) -> String {
    Contract.shared.weatherWords[condition] ?? condition.replacingOccurrences(of: "-", with: " ")
  }

  public var symbol: String { Self.symbol(condition) }

  public static func symbol(_ condition: String) -> String {
    switch condition {
    case "sunny": "sun.max"
    case "clear-night": "moon.stars"
    case "partlycloudy": "cloud.sun"
    case "cloudy": "cloud"
    case "fog": "cloud.fog"
    case "rainy": "cloud.rain"
    case "pouring": "cloud.heavyrain"
    case "lightning", "lightning-rainy": "cloud.bolt.rain"
    case "snowy": "cloud.snow"
    case "snowy-rainy", "hail": "cloud.sleet"
    case "windy", "windy-variant": "wind"
    default: "thermometer.medium"
    }
  }
}

extension VisorClient {
  /// The weather now; nil while Home Assistant isn't set up.
  public func weather() async throws -> HomeWeather? {
    nonisolated struct Reading: Decodable { let weather: HomeWeather? }

    return try await get("/api/home-assistant/weather", as: Reading.self).weather
  }

  public func forecast() async throws -> Forecast? {
    nonisolated struct Reading: Decodable { let forecast: Forecast? }

    return try await get("/api/home-assistant/forecast", as: Reading.self).forecast
  }
}
