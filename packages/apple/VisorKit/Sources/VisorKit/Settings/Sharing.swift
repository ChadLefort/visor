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

public struct NearbyInstance: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let url: String
  public let ca: String
  public let local: String?
  public let color: String?
  public let icon: String?
  public let linked: Bool

  public var place: String {
    let host = URL(string: url)?.host() ?? url
    let own = local.flatMap { URL(string: $0)?.host() }.map { " (\($0))" } ?? ""

    return "\(host)\(own) · certificate \(CertificateFingerprint.short(ca))"
  }
}

public enum SharingService {
  public static let view = Query<SharingView>.get(
    QueryKey(["sharing"]), "/api/sharing", every: .seconds(30), saved: false)
  public static let nearby = Query<[NearbyInstance]>.get(
    QueryKey(["sharing", "nearby"]), "/api/sharing/nearby", saved: false)
}

public struct PhoneInvite: Decodable, Sendable, Hashable {
  public let url: String
  public let fingerprint: String
  public let until: Double
}

extension VisorClient {
  public func share(_ enabled: Bool) async throws -> SharingView {
    try await post("/api/sharing", ["enabled": enabled])
  }

  public func renameOnNetwork(_ name: String) async throws -> SharingView {
    try await post("/api/sharing/name", ["name": name])
  }

  public func invitePhone() async throws -> PhoneInvite { try await post("/api/sharing/phone") }
}
