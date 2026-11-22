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
  private(set) var serversRead = Resource<ServersOverview>()
  /// The rest of today, nil until it's read.
  private(set) var today: [Occurrence]?
  private var saved: [HomeCard]?
  @ObservationIgnored private var savedLanded = false
  @ObservationIgnored private var client: VisorClient?

  /// Reads from another Visor, or none, forgetting what the last one showed.
  func attach(_ client: VisorClient?) {
    self.client = client
    weather = nil
    forecast = nil
    serversRead = Resource()
    today = nil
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
        client, now: cards.map { [.homeCards: .array($0.map(\.json))] } ?? [:],
        remove: cards == nil ? [.homeCards] : [])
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
      if let fake = DemoMode.forecast { forecast = fake }
    #endif

    if kinds.contains(.weather), dashboard?.homeAssistant?.connected == true, forecast == nil {
      forecast = try? await client.forecast()
    }

    if kinds.contains(.server) || kinds.contains(.containers) { await loadServers() }

    if kinds.contains(.today) {
      let start = Calendar.current.startOfDay(for: .now)
      let end = Calendar.current.date(byAdding: .day, value: 1, to: start) ?? .now

      let sources = try? await client.calendar(from: start, to: end)

      today = sources.map { Occurrence.all($0).filter { $0.on(start) && ($0.allDay || $0.end > .now) } } ?? today ?? []
    }
  }

  var servers: ServersOverview? { serversRead.value }

  func loadServers() async { await serversRead.load(client) { try await $0.servers() } }

  /// Reads Beszel's systems now and every 30 seconds after, while a screen showing them is open.
  func followServers() async {
    await loadServers()
    await serversRead.poll(client, every: .seconds(30)) { try await $0.servers() }
  }

  /// Reads the weather, which the server reads from Home Assistant at most every ten minutes. Until
  /// the dashboard says whether Home Assistant is set up, it's read anyway, so the greeting has it.
  func loadWeather(_ dashboard: Dashboard?) async {
    guard dashboard == nil || dashboard?.homeAssistant != nil, let client else { return }

    weather = try? await client.weather()
  }
}
