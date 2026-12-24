import Foundation

public struct PushSettings: Decodable, Sendable, Hashable {
  public let devices: [PushDevice]
  public let apns: Bool?
  // oxlint-disable-next-line visor/comments -- what the server means by a missing relayUrl
  /// Absent only when the server has no push relay, not when iPhone notifications are off.
  public let relayUrl: URL?
  public let forward: String?
  public let error: String?

  public var apnsSwitch: ApnsSwitch {
    if relayUrl == nil { return .noRelay }

    if let forward { return .managed(URL(string: forward)?.host() ?? forward) }

    return .available
  }
}

public enum ApnsSwitch: Sendable, Hashable {
  case available
  case noRelay
  case managed(String)
}

public struct PushDevice: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let kind: String
  public let service: String?
  public let addedAt: String?

  public var name: String { kind == "phone" ? "iPhone app" : "Browser through \(service ?? "a push service")" }
}

struct PushEndpoints: Decodable, Sendable {
  let settings: String
  let notices: String
  let register: String
  let unregister: String
  let activity: String
  let activityStart: String
  let removeDevice: String
  let apnsEnabled: String
  let dismissed: String
  let presence: String
}

public struct PushRegistration: Sendable {
  public let pushKey: String
  public let device: String
}

extension VisorClient {
  /// Hands over this phone's device token with the push relay's credential for it, and answers the
  /// key the server will seal its alerts with. `credential(false)` gives the credential the phone
  /// kept; when the server says the relay refused it, as after the relay's secret changed, the phone
  /// registers once more with `credential(true)`, a new one.
  public func registerPush(
    _ token: String, environment: String, credential: @Sendable (_ renew: Bool) async throws -> String
  ) async throws -> PushRegistration {
    nonisolated struct Answer: Decodable {
      let pushKey: String
      let device: String
      let attest: Bool?
    }

    func register(_ relayCredential: String) async throws -> Answer {
      try await post(
        Contract.shared.pushEndpoints.register,
        ["token": token, "environment": environment, "relayCredential": relayCredential], as: Answer.self)
    }

    let answer = try await register(credential(false))

    let kept = answer.attest == true ? try await register(credential(true)) : answer

    return PushRegistration(pushKey: kept.pushKey, device: kept.device)
  }

  public func pushRelay() async throws -> URL? {
    nonisolated struct Answer: Decodable { let relayUrl: URL? }

    return try await get(Contract.shared.pushEndpoints.settings, as: Answer.self).relayUrl
  }

  public func pushSettings() async throws -> PushSettings { try await get(Contract.shared.pushEndpoints.settings) }

  public func removePushDevice(_ id: String) async throws -> PushSettings {
    try await post(Contract.shared.pushEndpoints.removeDevice, ["id": id])
  }

  public func setPushEnabled(_ enabled: Bool) async throws -> PushSettings {
    try await post(Contract.shared.pushEndpoints.apnsEnabled, ["enabled": enabled])
  }

  public func unregisterPush(_ token: String) async throws {
    try await send(Contract.shared.pushEndpoints.unregister, ["token": token])
  }

  public func registerActivity(_ token: String, device: String, environment: String) async throws {
    try await send(
      Contract.shared.pushEndpoints.activity, ["token": token, "device": device, "environment": environment])
  }

  public func registerActivityStart(_ token: String, device: String, environment: String) async throws {
    try await send(
      Contract.shared.pushEndpoints.activityStart, ["token": token, "device": device, "environment": environment])
  }

  public func dismissed(_ ids: [String], device: String?) async throws {
    var body: [String: JSONValue] = ["ids": .array(ids.map(JSONValue.string))]

    if let device { body["device"] = .string(device) }

    try await send(Contract.shared.pushEndpoints.dismissed, body)
  }

  public func clearedNotices() async throws -> [String] {
    nonisolated struct Answer: Decodable { let ids: [String] }

    return try await get(Contract.shared.pushEndpoints.dismissed, as: Answer.self).ids
  }

  // oxlint-disable-next-line visor/comments -- the server overrides this default
  /// How often a page says what it shows until the server answers how often it wants to hear.
  public static var presenceEvery: Duration { .milliseconds(Contract.shared.presenceEveryMs) }

  @discardableResult
  public func present(_ key: String?, page: String) async throws -> Duration {
    nonisolated struct Answer: Decodable { let everyMs: Int }

    var body: [String: JSONValue] = ["page": .string(page)]

    if let key { body["conversation"] = .string(key) }

    return .milliseconds(try await post(Contract.shared.pushEndpoints.presence, body, as: Answer.self).everyMs)
  }
}
