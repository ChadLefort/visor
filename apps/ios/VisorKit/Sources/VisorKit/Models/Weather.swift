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

  /// A condition in words, like "partly cloudy".
  public static func words(_ condition: String) -> String {
    switch condition {
    case "partlycloudy": "partly cloudy"
    case "clear-night": "clear"
    case "lightning-rainy": "stormy"
    case "lightning": "stormy"
    case "snowy-rainy": "sleety"
    case "pouring": "pouring"
    case "exceptional": "unusual out"
    default: condition.replacingOccurrences(of: "-", with: " ")
    }
  }

  /// An SF Symbol for the condition.
  public var symbol: String { Self.symbol(condition) }

  /// An SF Symbol for a condition.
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
