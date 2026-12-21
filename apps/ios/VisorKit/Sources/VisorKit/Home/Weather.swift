import Foundation

public struct HomeWeather: Decodable, Sendable, Hashable {
  public let temperature: Double
  public let unit: String
  public let condition: String

  public var line: String {
    "\(Int(temperature.rounded()))° and \(words)"
  }

  public var words: String { Self.words(condition) }

  public static func words(_ condition: String) -> String {
    Contract.shared.weatherWords[condition] ?? condition.replacingOccurrences(of: "-", with: " ")
  }

  public var symbol: String { Self.symbol(condition) }

  public static func symbol(_ condition: String) -> String { knownSymbol(condition) ?? "thermometer.medium" }

  static func knownSymbol(_ condition: String) -> String? {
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
    case "exceptional": "exclamationmark.triangle"
    default: nil
    }
  }
}
