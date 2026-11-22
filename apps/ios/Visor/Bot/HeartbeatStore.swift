import Foundation
import Observation
import VisorKit

/// The settings the phone reads or writes, by the server's names.
enum HeartbeatSetting: String {
  case enabled, windows, days, everyMinutes, quietMinutes, timeZone, sources, instructions, model
}

/// The heartbeat as the server keeps it, with typed changes held for the save bar. A save sends every
/// setting back as it read it, the ones the phone doesn't edit included, as the web form does.
@Observable
final class HeartbeatStore {
  let read = Resource<Heartbeat>()
  /// Typed changes not saved yet, by setting.
  private(set) var pending: [HeartbeatSetting: JSONValue] = [:]
  private(set) var busy = false
  /// The latest check when one started from here, until a read shows a newer one.
  private var checkedAfter: String??

  var saved: Heartbeat? { read.value }

  /// A check started from here, until a read shows how it went.
  var checking: Bool { checkedAfter.map { $0 == saved?.beats?.first?.at } ?? false }

  func load(_ client: VisorClient?) async { await read.load(client) { try await $0.heartbeat() } }

  /// Checks run in the background, so the screen looks again now and then for the latest, as the web does.
  func poll(_ client: VisorClient?) async { await read.poll(client, every: .seconds(15)) { try await $0.heartbeat() } }

  func value(_ key: HeartbeatSetting) -> JSONValue? { pending[key] ?? savedValue(key) }

  /// What the server has, leaving out changes waiting for the save bar.
  func savedValue(_ key: HeartbeatSetting) -> JSONValue? { saved?.settings[key.rawValue] }

  func stage(_ key: HeartbeatSetting, _ value: JSONValue) {
    pending[key] = value == savedValue(key) ? nil : value
  }

  func discard() { pending = [:] }

  var dirty: Bool { !pending.isEmpty }

  /// Saves the pending changes, with `now` on top, like the switch that saves the form as it stands.
  func save(_ client: VisorClient, now: [HeartbeatSetting: JSONValue] = [:]) async throws {
    guard let saved else { return }

    var settings = saved.settings

    for (key, value) in pending.merging(now, uniquingKeysWith: { _, new in new }) { settings[key.rawValue] = value }

    // The web saves in the browser's zone; the phone's is the owner's too. A missing model is Pi's default.
    settings[HeartbeatSetting.timeZone.rawValue] = .string(TimeZone.current.identifier)
    settings[HeartbeatSetting.model.rawValue] = settings[HeartbeatSetting.model.rawValue] ?? .null

    busy = true
    defer { busy = false }

    read.set(try await client.saveHeartbeat(settings))
    pending = [:]
  }

  func check(_ client: VisorClient) async throws {
    busy = true
    defer { busy = false }

    read.set(try await client.checkHeartbeat())
    checkedAfter = .some(saved?.beats?.first?.at)
  }
}
