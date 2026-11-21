import Foundation
import Observation
import VisorKit

/// The heartbeat as the server keeps it, with typed changes held for the save bar. A save sends every
/// setting back as it read it, the ones the phone doesn't edit included, as the web form does.
@Observable
final class HeartbeatStore {
  private(set) var saved: Heartbeat?
  /// Typed changes not saved yet, by setting.
  private(set) var pending: [String: JSONValue] = [:]
  private(set) var busy = false
  /// A check started from here, until the next read shows how it went.
  private(set) var checking = false
  private(set) var loadFailure: String?

  static let every = [15, 30, 60]
  static let quiet = [60, 120, 180, 240]
  static let maxWindows = 6
  static let maxInstructions = 4000

  func load(_ client: VisorClient?) async {
    guard let client else { return }

    do {
      let read = try await client.get("/api/heartbeat", as: Heartbeat.self)

      if read.beats?.first?.at != saved?.beats?.first?.at { checking = false }
      saved = read
      loadFailure = nil
    } catch {
      loadFailure = error.localizedDescription
    }
  }

  func value(_ key: String) -> JSONValue? { pending[key] ?? saved?.settings[key] }

  func stage(_ key: String, _ value: JSONValue) {
    pending[key] = value == saved?.settings[key] ? nil : value
  }

  func discard() { pending = [:] }

  var dirty: Bool { !pending.isEmpty }

  /// Saves the pending changes, with `now` on top, like the switch that saves the form as it stands.
  func save(_ client: VisorClient?, now: [String: JSONValue] = [:]) async throws {
    guard let client, let saved else { return }

    var settings = saved.settings

    for (key, value) in pending.merging(now, uniquingKeysWith: { _, new in new }) { settings[key] = value }

    // The web saves in the browser's zone; the phone's is the owner's too. A missing model is Pi's default.
    settings["timeZone"] = .string(TimeZone.current.identifier)
    settings["model"] = settings["model"] ?? .null

    busy = true
    defer { busy = false }

    self.saved = try await client.post("/api/heartbeat", settings, as: Heartbeat.self)
    pending = [:]
  }

  func check(_ client: VisorClient?) async throws {
    guard let client else { return }

    busy = true
    defer { busy = false }

    saved = try await client.post("/api/heartbeat/check", as: Heartbeat.self)
    checking = true
  }
}
