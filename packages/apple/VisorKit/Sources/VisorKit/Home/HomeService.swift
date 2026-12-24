import Foundation

public enum HomeService {
  public static let root = QueryKey("home")

  private nonisolated struct Weather: Decodable, Sendable { let weather: HomeWeather? }

  private nonisolated struct Outlook: Decodable, Sendable { let forecast: Forecast? }

  public static let weather = Query<HomeWeather?>.get(
    root.appending("weather"), "/api/home-assistant/weather", as: Weather.self,
    fresh: Contract.shared.queryTiming.weather.fresh
  ) { $0.weather }

  public static let forecast = Query<Forecast?>.get(
    root.appending("forecast"), "/api/home-assistant/forecast", as: Outlook.self,
    fresh: Contract.shared.queryTiming.weather.fresh, every: Contract.shared.queryTiming.weather.fresh
  ) { $0.forecast }
}
