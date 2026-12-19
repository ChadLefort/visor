import Foundation

public struct SharingView: Decodable, Sendable, Hashable {
  public let available: Bool
  public let enabled: Bool
  public let state: String
  public let url: String?
  public let name: String
  public let hostname: String
  public let nameLocked: String?
  public let certificate: String
  public let phones: Int
  public let problem: String?
}

public struct PhoneInvite: Decodable, Sendable, Hashable {
  public let url: String
  public let fingerprint: String
  public let until: Double
}

extension VisorClient {
  public func sharing() async throws -> SharingView { try await get("/api/sharing") }

  public func share(_ enabled: Bool) async throws -> SharingView {
    try await post("/api/sharing", ["enabled": enabled])
  }

  public func renameOnNetwork(_ name: String) async throws -> SharingView {
    try await post("/api/sharing/name", ["name": name])
  }

  public func invitePhone() async throws -> PhoneInvite { try await post("/api/sharing/phone") }
}
