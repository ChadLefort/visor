import Foundation
import Observation
import VisorKit

/// What Home's cards read beside the dashboard, and only for the cards on it: the weather now and
/// its forecast, Beszel's systems, and the rest of today. Also the cards just saved here, which show
/// until the dashboard brings them back.
@Observable
final class HomeSources {
  /// Home Assistant's weather now, while it's set up.
  private(set) var weather: HomeWeather?
  private(set) var forecast: Forecast?
  private(set) var servers: ServersOverview?
  private(set) var today: [Occurrence] = []
  private var saved: [HomeCard]?
  @ObservationIgnored private var savedLanded = false
  @ObservationIgnored private var client: VisorClient?

  /// Reads from another Visor, or none, forgetting what the last one showed.
  func attach(_ client: VisorClient?) {
    self.client = client
    weather = nil
    forecast = nil
    servers = nil
    today = []
    saved = nil
  }

  /// Home's cards as Customize Home saved them, here or on the desktop.
  func cards(_ dashboard: Dashboard?) -> [HomeCard] { saved ?? HomeCard.cards(dashboard?.home?.cards) }

  /// A dashboard sent after a save has landed carries the saved cards, so it takes over from them.
  func dashboardArrived() {
    if savedLanded { saved = nil }
  }

  /// Saves Home's cards; nil puts back the default cards.
  func save(_ cards: [HomeCard]?) async throws {
    guard let client else { return }

    saved = cards ?? HomeCard.defaults
    savedLanded = false

    do {
      try await SettingsStore().write(
        client, now: cards.map { ["homeCards": .array($0.map(\.json))] } ?? [:],
        remove: cards == nil ? ["homeCards"] : [])
      savedLanded = true
    } catch {
      saved = nil

      throw error
    }
  }

  /// Reads what the cards on Home show, given the dashboard.
  func load(for cards: [HomeCard], dashboard: Dashboard?) async {
    guard let client else { return }

    let kinds = Set(cards.map(\.kind))

    #if DEBUG
      // Tours draw the weather cards without a Home Assistant forecast: `-VisorFakeForecast YES`.
      if UserDefaults.standard.bool(forKey: "VisorFakeForecast") {
        forecast = try? JSONDecoder().decode(Forecast.self, from: Data(Self.sampleForecast.utf8))
      }
    #endif

    if kinds.contains(.weather), dashboard?.homeAssistant?.connected == true, forecast == nil {
      nonisolated struct Reading: Decodable { let forecast: Forecast? }

      forecast = (try? await client.get("/api/home-assistant/forecast", as: Reading.self))?.forecast
    }

    if kinds.contains(.server) || kinds.contains(.containers) { await loadServers() }

    if kinds.contains(.today) {
      let start = Calendar.current.startOfDay(for: .now)
      let end = Calendar.current.date(byAdding: .day, value: 1, to: start) ?? .now

      if let sources = try? await client.get(CalendarSources.path(from: start, to: end), as: CalendarSources.self) {
        today = Occurrence.all(sources).filter { $0.on(start) && ($0.allDay || $0.end > .now) }
      }
    }
  }

  func loadServers() async {
    let path = VisorClient.path("/api/servers", ["range": ServerRanges.all.first ?? "1h"])

    servers = try? await client?.get(path, as: ServersOverview.self)
  }

  /// Reads the weather, which the server reads from Home Assistant at most every ten minutes. Until
  /// the dashboard says whether Home Assistant is set up, it's read anyway, so the greeting has it.
  func loadWeather(_ dashboard: Dashboard?) async {
    nonisolated struct Reading: Decodable { let weather: HomeWeather? }

    guard dashboard == nil || dashboard?.homeAssistant != nil, let client else { return }

    weather = (try? await client.get("/api/home-assistant/weather", as: Reading.self))?.weather
  }

  #if DEBUG
    static let sampleForecast =
      #"{"now":{"temperature":62.4,"unit":"°F","condition":"partlycloudy","apparent":60,"humidity":54,"windSpeed":9,"windUnit":"mph","uv":3},"hourly":[{"at":"2026-11-21T09:00:00.000Z","temperature":62,"condition":"partlycloudy","precipitation":0},{"at":"2026-11-21T10:00:00.000Z","temperature":61,"condition":"partlycloudy","precipitation":8},{"at":"2026-11-21T11:00:00.000Z","temperature":60,"condition":"partlycloudy","precipitation":16},{"at":"2026-11-21T12:00:00.000Z","temperature":59,"condition":"partlycloudy","precipitation":24},{"at":"2026-11-21T13:00:00.000Z","temperature":58,"condition":"rainy","precipitation":32},{"at":"2026-11-21T14:00:00.000Z","temperature":57,"condition":"rainy","precipitation":40},{"at":"2026-11-21T15:00:00.000Z","temperature":56,"condition":"rainy","precipitation":48},{"at":"2026-11-21T16:00:00.000Z","temperature":55,"condition":"rainy","precipitation":56},{"at":"2026-11-21T17:00:00.000Z","temperature":54,"condition":"rainy","precipitation":64},{"at":"2026-11-21T18:00:00.000Z","temperature":53,"condition":"rainy","precipitation":72},{"at":"2026-11-21T19:00:00.000Z","temperature":52,"condition":"rainy","precipitation":80},{"at":"2026-11-21T20:00:00.000Z","temperature":51,"condition":"rainy","precipitation":88}],"daily":[{"date":"2026-11-21","high":64,"low":48,"condition":"cloudy","precipitation":0},{"date":"2026-11-22","high":65,"low":49,"condition":"sunny","precipitation":10},{"date":"2026-11-23","high":66,"low":50,"condition":"sunny","precipitation":20},{"date":"2026-11-24","high":67,"low":51,"condition":"cloudy","precipitation":30},{"date":"2026-11-25","high":68,"low":52,"condition":"sunny","precipitation":40},{"date":"2026-11-26","high":69,"low":53,"condition":"sunny","precipitation":50},{"date":"2026-11-27","high":70,"low":54,"condition":"cloudy","precipitation":60}]}"#
  #endif
}
