import Foundation

public struct SkillInfo: Decodable, Sendable, Hashable {
  public let name: String
  public let description: String
}

extension VisorClient {
  public func skills() async throws -> [SkillInfo] {
    nonisolated struct Capabilities: Decodable { let skills: [SkillInfo] }

    return try await get("/api/capabilities", as: Capabilities.self).skills
  }
}
