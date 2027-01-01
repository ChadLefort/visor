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

  private struct Held<Value> {
    let value: Value
    var landed = false
  }

  private var heldCards: Held<[HomeCard]>?
  private var heldCorner: Held<HomeUsageCorner>?
  private var queries: QueryStore?

  func attach(_ queries: QueryStore) {
    if queries !== self.queries {
      heldCards = nil
      heldCorner = nil
    }

    self.queries = queries
  }

  var weather: HomeWeather? { queries?[HomeService.weather].value ?? nil }

  var forecast: Forecast? { queries?[HomeService.forecast].value ?? nil }

  var servers: ServersOverview? { queries?[ServersService.overview()].value }

  func today(_ dashboard: Dashboard?, live: LiveDashboard, now: Date = .now) -> HomeToday {
    HomeToday(
      dashboard, kept: live.kept, trouble: live.problem ?? live.status.trouble?.problem.message,
      calendars: queries?[CalendarService.calendars].value?.calendars ?? [], now: now)
  }

  func cards(_ dashboard: Dashboard?) -> [HomeCard] { heldCards?.value ?? HomeCard.cards(dashboard?.home?.cards) }

  func untouched(_ dashboard: Dashboard?) -> Bool {
    guard let dashboard, heldCards == nil else { return false }

    return dashboard.home?.cards == nil
  }

  func dashboardArrived() {
    if heldCards?.landed == true { heldCards = nil }
    if heldCorner?.landed == true { heldCorner = nil }
  }

  func usageCorner(_ dashboard: Dashboard?) -> HomeUsageCorner {
    heldCorner?.value ?? HomeUsageCorner(saved: dashboard?.home?.usage)
  }

  func save(_ corner: HomeUsageCorner) async throws {
    try await save(\.heldCorner, corner, .homeUsage, corner == .standard ? nil : .string(corner.rawValue))
  }

  func save(_ cards: [HomeCard]?) async throws {
    try await save(
      \.heldCards, cards ?? HomeCard.defaults, .homeCards, cards.map { .array($0.map(\.json)) })
  }

  private func save<Value>(
    _ held: ReferenceWritableKeyPath<HomeSources, Held<Value>?>, _ value: Value, _ key: SettingKey, _ json: JSONValue?
  ) async throws {
    guard let queries else { return }

    self[keyPath: held] = Held(value: value)

    do {
      _ = try await queries.mutate(SettingsService.change([key.rawValue: json]))
      self[keyPath: held]?.landed = true
    } catch {
      self[keyPath: held] = nil

      throw error
    }
  }

  func origin(of cards: [HomeCard], dashboard: Dashboard?) -> Origin {
    let kinds = Set(cards.map(\.kind))

    return Origin(
      server: queries.map(ObjectIdentifier.init), kinds: kinds,
      forecasts: kinds.contains(.weather) && dashboard?.homeAssistant?.connected == true)
  }

  func follow(_ cards: [HomeCard], dashboard: Dashboard?, in window: WindowVisibility) async {
    guard let queries else { return }

    let origin = origin(of: cards, dashboard: dashboard)
    let kinds = origin.kinds

    await withTaskGroup(of: Void.self) { group in
      if origin.forecasts {
        group.addTask { await queries[HomeService.forecast].watch(seen: window.seen) }
      }

      if kinds.contains(.server) || kinds.contains(.containers) {
        group.addTask { await queries[ServersService.overview()].watch(seen: window.seen) }
      }

      if kinds.contains(.today) {
        group.addTask { await queries[CalendarService.calendars].watch() }
      }
    }
  }

  func loadServers() async { await queries?[ServersService.overview()].load() }

  func loadWeather(_ dashboard: Dashboard?) async {
    guard dashboard == nil || dashboard?.homeAssistant != nil else { return }

    await queries?[HomeService.weather].load()
  }
}

extension AppModel {
  var homeProblems: [String] { [live.problem].compactMap { $0 } + (dashboard?.jira?.troubles ?? []) }
}
