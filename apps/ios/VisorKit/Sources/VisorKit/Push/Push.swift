import Foundation

public struct PushSettings: Decodable, Sendable, Hashable {
  public let devices: [PushDevice]
  public let relayUrl: URL?
  public let forward: String?
  public let error: String?
}

public struct PushDevice: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let kind: String
  public let service: String?
  public let addedAt: String?

  public var name: String { kind == "phone" ? "iPhone app" : "Browser through \(service ?? "a push service")" }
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
        "/api/push/apns/register", ["token": token, "environment": environment, "relayCredential": relayCredential],
        as: Answer.self)
    }

    let answer = try await register(credential(false))

    let kept = answer.attest == true ? try await register(credential(true)) : answer

    return PushRegistration(pushKey: kept.pushKey, device: kept.device)
  }

  public func pushRelay() async throws -> URL? {
    nonisolated struct Answer: Decodable { let relayUrl: URL? }

    return try await get("/api/push", as: Answer.self).relayUrl
  }

  public func pushSettings() async throws -> PushSettings { try await get("/api/push") }

  public func removePushDevice(_ id: String) async throws -> PushSettings {
    try await post("/api/push/devices/remove", ["id": id])
  }

  public func unregisterPush(_ token: String) async throws {
    try await send("/api/push/apns/unregister", ["token": token])
  }

  public func registerActivity(_ token: String, device: String, environment: String) async throws {
    try await send("/api/push/apns/activity", ["token": token, "device": device, "environment": environment])
  }

  public func registerActivityStart(_ token: String, device: String, environment: String) async throws {
    try await send("/api/push/apns/activity-start", ["token": token, "device": device, "environment": environment])
  }

  public func dismissed(_ ids: [String], device: String?) async throws {
    var body: [String: JSONValue] = ["ids": .array(ids.map(JSONValue.string))]

    if let device { body["device"] = .string(device) }

    try await send("/api/push/dismissed", body)
  }

  public func clearedNotices() async throws -> [String] {
    nonisolated struct Answer: Decodable { let ids: [String] }

    return try await get("/api/push/dismissed", as: Answer.self).ids
  }

  @discardableResult
  public func present(_ key: String?, page: String) async throws -> Duration {
    nonisolated struct Answer: Decodable { let everyMs: Int }

    var body: [String: JSONValue] = ["page": .string(page)]

    if let key { body["conversation"] = .string(key) }

    return .milliseconds(try await post("/api/push/presence", body, as: Answer.self).everyMs)
  }
}
