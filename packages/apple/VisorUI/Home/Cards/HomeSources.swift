import Foundation
import Observation
import VisorKit

@Observable
final class HomeSources {
  struct Origin: Equatable {
    fileprivate let server: ObjectIdentifier?
    fileprivate let kinds: Set<HomeCard.Kind>
    fileprivate let forecasts: Bool
  }

  private var saved: [HomeCard]?
  @ObservationIgnored private var savedLanded = false
  private var savedCorner: HomeUsageCorner?
  @ObservationIgnored private var cornerLanded = false
  private var queries: QueryStore?

  func attach(_ queries: QueryStore) {
    if queries !== self.queries {
      saved = nil
      savedLanded = false
      savedCorner = nil
      cornerLanded = false
    }

    self.queries = queries
  }

  var weather: HomeWeather? { queries?[HomeService.weather].value ?? nil }

  var forecast: Forecast? { queries?[HomeService.forecast].value ?? nil }

  var servers: ServersOverview? { queries?[ServersService.overview()].value }

  var today: [Occurrence]? {
    guard let queries else { return nil }

    let day = Self.today
    let sources = queries[CalendarService.sources(from: day.start, to: day.end)]

    guard let read = sources.value else { return sources.problem == nil ? nil : [] }

    return Occurrence.all(read, calendars: queries[CalendarService.calendars].value?.calendars ?? [])
      .filter { $0.on(day.start) && ($0.allDay || $0.end > .now) }
  }

  private static var today: DateInterval {
    let start = Calendar.current.startOfDay(for: .now)

    return DateInterval(start: start, end: Calendar.current.date(byAdding: .day, value: 1, to: start) ?? .now)
  }

  func cards(_ dashboard: Dashboard?) -> [HomeCard] { saved ?? HomeCard.cards(dashboard?.home?.cards) }

  /// A dashboard sent after a save has landed carries the saved cards, so it takes over from them.
  func dashboardArrived() {
    if savedLanded { saved = nil }
    if cornerLanded { savedCorner = nil }
  }

  func usageCorner(_ dashboard: Dashboard?) -> HomeUsageCorner {
    savedCorner ?? HomeUsageCorner(saved: dashboard?.home?.usage)
  }

  func save(_ corner: HomeUsageCorner) async throws {
    guard queries != nil else { return }

    savedCorner = corner
    cornerLanded = false

    do {
      try await write(.homeUsage, corner == .standard ? nil : .string(corner.rawValue))
      cornerLanded = true
    } catch {
      savedCorner = nil

      throw error
    }
  }

  func save(_ cards: [HomeCard]?) async throws {
    guard queries != nil else { return }

    saved = cards ?? HomeCard.defaults
    savedLanded = false

    do {
      try await write(.homeCards, cards.map { .array($0.map(\.json)) })
      savedLanded = true
    } catch {
      saved = nil

      throw error
    }
  }

  private func write(_ key: SettingKey, _ value: JSONValue?) async throws {
    guard let queries else { return }

    _ = try await queries.mutate(SettingsService.change([key.rawValue: value]))
  }

  func origin(of cards: [HomeCard], dashboard: Dashboard?) -> Origin {
    let kinds = Set(cards.map(\.kind))

    return Origin(
      server: queries.map(ObjectIdentifier.init), kinds: kinds,
      forecasts: kinds.contains(.weather) && dashboard?.homeAssistant?.connected == true)
  }

  func load(for cards: [HomeCard], dashboard: Dashboard?) async {
    guard let queries else { return }

    let origin = origin(of: cards, dashboard: dashboard)
    let kinds = origin.kinds
    let day = Self.today

    await withTaskGroup(of: Void.self) { group in
      if origin.forecasts {
        group.addTask { await queries[HomeService.forecast].load() }
      }

      if kinds.contains(.server) || kinds.contains(.containers) {
        group.addTask { await queries[ServersService.overview()].load() }
      }

      if kinds.contains(.today) {
        group.addTask { await queries[CalendarService.calendars].load() }
        group.addTask { await queries[CalendarService.sources(from: day.start, to: day.end)].load() }
      }
    }
  }

  func loadServers() async { await queries?[ServersService.overview()].load() }

  /// Read even before the dashboard says Home Assistant is set up, so the greeting has it.
  func loadWeather(_ dashboard: Dashboard?) async {
    guard dashboard == nil || dashboard?.homeAssistant != nil else { return }

    await queries?[HomeService.weather].load()
  }
}
