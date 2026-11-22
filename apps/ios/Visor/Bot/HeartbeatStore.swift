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
  /// A check started from here, until the next read shows how it went.
  private(set) var checking = false

  var saved: Heartbeat? { read.value }

  func load(_ client: VisorClient?) async {
    let last = saved?.beats?.first?.at

    await read.load(client) { try await $0.get("/api/heartbeat", as: Heartbeat.self) }

    if saved?.beats?.first?.at != last { checking = false }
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
    checking = true
  }
}
