import Foundation

/// Where pushes reach this phone: its APNs device token and its Live Activity's tokens, each sent with
/// the APNs environment the build uses.
extension VisorClient {
  public func registerPush(_ token: String, environment: String) async throws {
    try await send("/api/push/apns/register", ["token": token, "environment": environment])
  }

  /// The update token of the phone's one Live Activity.
  public func registerActivity(_ token: String, device: String, environment: String) async throws {
    try await send("/api/push/apns/activity", ["token": token, "device": device, "environment": environment])
  }

  /// The token that lets the server start a Live Activity.
  public func registerActivityStart(_ token: String, device: String, environment: String) async throws {
    try await send("/api/push/apns/activity-start", ["token": token, "device": device, "environment": environment])
  }

  /// Says which conversation a page shows, or none, and answers how long until it should say so again.
  @discardableResult
  public func present(_ key: String?, page: String) async throws -> Duration {
    nonisolated struct Answer: Decodable { let everyMs: Int }

    var body: [String: JSONValue] = ["page": .string(page), "desktopFocused": .bool(false)]

    if let key { body["conversation"] = .string(key) }

    return .milliseconds(try await post("/api/push/presence", body, as: Answer.self).everyMs)
  }
}
