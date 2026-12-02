import Foundation
import Observation
import VisorKit

@Observable
final class HomeSources {
  private(set) var weather: HomeWeather?
  private(set) var forecast: Forecast?
  private(set) var serversRead = Resource<ServersOverview>()
  private(set) var today: [Occurrence]?
  private var saved: [HomeCard]?
  @ObservationIgnored private var savedLanded = false
  @ObservationIgnored private var client: VisorClient?

  func attach(_ client: VisorClient?) {
    self.client = client
    weather = nil
    forecast = nil
    serversRead = Resource()
    today = nil
    saved = nil
  }

  func cards(_ dashboard: Dashboard?) -> [HomeCard] { saved ?? HomeCard.cards(dashboard?.home?.cards) }

  /// A dashboard sent after a save has landed carries the saved cards, so it takes over from them.
  func dashboardArrived() {
    if savedLanded { saved = nil }
  }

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

      async let calendars = client.calendars()
      let sources = try? await client.calendar(from: start, to: end)
      let known = (try? await calendars)?.calendars ?? []

      today =
        sources.map { Occurrence.all($0, calendars: known).filter { $0.on(start) && ($0.allDay || $0.end > .now) } }
        ?? today ?? []
    }
  }

  var servers: ServersOverview? { serversRead.value }

  func loadServers() async { await serversRead.load(client) { try await $0.servers() } }

  func followServers() async {
    await loadServers()
    await serversRead.poll(client, every: .seconds(30)) { try await $0.servers() }
  }

  /// Read even before the dashboard says Home Assistant is set up, so the greeting has it.
  func loadWeather(_ dashboard: Dashboard?) async {
    guard dashboard == nil || dashboard?.homeAssistant != nil, let client else { return }

    weather = try? await client.weather()
  }
}
