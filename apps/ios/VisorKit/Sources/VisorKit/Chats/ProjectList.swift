import Foundation

public struct FoundRepository: Decodable, Sendable, Hashable, Identifiable {
  public let path: String
  public let name: String

  public var id: String { path }
}

extension VisorClient {
  public func addProjects(_ paths: [String]) async throws {
    try await send("/api/projects", ["paths": paths])
  }

  public func removeProject(_ path: String) async throws {
    try await send("/api/projects/remove", ["path": path])
  }

  public func projectChats(_ path: String) async throws -> Int {
    nonisolated struct Count: Decodable { let chats: Int }

    let count: Count = try await get(Self.path("/api/projects/chats", ["path": path]))

    return count.chats
  }

  public func repositories(in directory: String) async throws -> [FoundRepository] {
    try await get(Self.path("/api/projects/repositories", ["folder": directory]))
  }
}
