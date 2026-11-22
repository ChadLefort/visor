import Foundation
import Observation
import VisorKit

/// The heartbeat as the server keeps it, with typed changes held for the save bar. A save sends every
/// setting back as it read it, the ones the phone doesn't edit included, as the web form does.
@Observable
final class HeartbeatStore {
  let read = Resource<Heartbeat>()
  /// Typed changes not saved yet, by setting.
  private(set) var pending: [String: JSONValue] = [:]
  private(set) var busy = false
  /// The latest check when one started from here, until a read shows a newer one.
  private var checkedAfter: String??

  var saved: Heartbeat? { read.value }

  /// A check started from here, until a read shows how it went.
  var checking: Bool { checkedAfter.map { $0 == saved?.beats?.first?.at } ?? false }

  func load(_ client: VisorClient?) async { await read.load(client, Self.fetch) }

  /// Checks run in the background, so the screen looks again now and then for the latest, as the web does.
  func poll(_ client: VisorClient?) async { await read.poll(client, every: .seconds(15), Self.fetch) }

  private static func fetch(_ client: VisorClient) async throws -> Heartbeat {
    try await client.get("/api/heartbeat", as: Heartbeat.self)
  }

  func value(_ key: String) -> JSONValue? { pending[key] ?? saved?.settings[key] }

  func stage(_ key: String, _ value: JSONValue) {
    pending[key] = value == saved?.settings[key] ? nil : value
  }

  func discard() { pending = [:] }

  var dirty: Bool { !pending.isEmpty }

  /// Saves the pending changes, with `now` on top, like the switch that saves the form as it stands.
  func save(_ client: VisorClient, now: [String: JSONValue] = [:]) async throws {
    guard let saved else { return }

    var settings = saved.settings

    for (key, value) in pending.merging(now, uniquingKeysWith: { _, new in new }) { settings[key] = value }

    // The web saves in the browser's zone; the phone's is the owner's too. A missing model is Pi's default.
    settings["timeZone"] = .string(TimeZone.current.identifier)
    settings["model"] = settings["model"] ?? .null

    busy = true
    defer { busy = false }

    read.set(try await client.post("/api/heartbeat", settings, as: Heartbeat.self))
    pending = [:]
  }

  func check(_ client: VisorClient) async throws {
    busy = true
    defer { busy = false }

    read.set(try await client.post("/api/heartbeat/check", as: Heartbeat.self))
    checkedAfter = .some(saved?.beats?.first?.at)
  }
}
