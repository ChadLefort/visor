import Foundation
import Observation
import VisorKit

@Observable
final class HomeSources {
  private struct Snapshot {
    let weather: HomeWeather?
    let forecast: Forecast?
    let servers: ServersOverview?
    let today: [Occurrence]?
  }

  private(set) var weather: HomeWeather?
  private(set) var forecast: Forecast?
  private(set) var serversRead = Resource<ServersOverview>()
  private(set) var today: [Occurrence]?
  private var saved: [HomeCard]?
  @ObservationIgnored private var savedLanded = false
  private var savedCorner: HomeUsageCorner?
  @ObservationIgnored private var cornerLanded = false
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var cache: [URL: Snapshot] = [:]

  func attach(_ client: VisorClient?) {
    if let previous = self.client, previous.server.origin != client?.server.origin {
      cache[previous.server.origin] = Snapshot(
        weather: weather, forecast: forecast, servers: serversRead.value, today: today)
    }

    self.client = client
    saved = nil
    savedLanded = false
    savedCorner = nil
    cornerLanded = false

    guard let client else {
      cache = [:]
      weather = nil
      forecast = nil
      serversRead = Resource()
      today = nil

      return
    }

    if let cached = cache[client.server.origin] {
      weather = cached.weather
      forecast = cached.forecast
      serversRead = Resource()
      if let servers = cached.servers { serversRead.set(servers) }
      today = cached.today
    } else {
      weather = nil
      forecast = nil
      serversRead = Resource()
      today = nil
    }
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
    guard client != nil else { return }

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
    guard client != nil else { return }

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
    guard let client else { return }

    try await SettingsStore().write(client, now: value.map { [key: $0] } ?? [:], remove: value == nil ? [key] : [])
  }

  func load(for cards: [HomeCard], dashboard: Dashboard?) async {
    guard let client else { return }

    let kinds = Set(cards.map(\.kind))
    let needsForecast = kinds.contains(.weather) && dashboard?.homeAssistant?.connected == true && forecast == nil
    let needsServers = kinds.contains(.server) || kinds.contains(.containers)
    let needsToday = kinds.contains(.today)

    await withTaskGroup(of: Void.self) { group in
      if needsForecast {
        group.addTask {
          let next = try? await client.forecast()

          await MainActor.run {
            if self.client === client, let next { self.forecast = next }
          }
        }
      }

      if needsServers {
        group.addTask { await self.loadServers() }
      }

      if needsToday {
        group.addTask {
          let start = Calendar.current.startOfDay(for: .now)
          let end = Calendar.current.date(byAdding: .day, value: 1, to: start) ?? .now

          async let calendars = client.calendars()
          async let sources = client.calendar(from: start, to: end)
          let fetched = try? await sources
          let known = (try? await calendars)?.calendars ?? []

          await MainActor.run {
            guard self.client === client else { return }

            self.today =
              fetched.map {
                Occurrence.all($0, calendars: known).filter { $0.on(start) && ($0.allDay || $0.end > .now) }
              }
              ?? self.today ?? []
          }
        }
      }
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

    let next = try? await client.weather()

    if self.client === client, let next { weather = next }
  }
}
