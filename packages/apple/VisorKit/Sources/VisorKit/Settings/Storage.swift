import Foundation

public struct StorageSnapshot: Decodable, Sendable, Hashable {
  public let used: Int64
  public let spare: Int64
  public let diskFree: Int64
  public let parts: [StoragePart]
  public let largest: [StorageChat]
  public let files: [StorageFiles]
}

public struct StoragePart: Decodable, Sendable, Hashable, Identifiable {
  public struct Removal: Decodable, Sendable, Hashable {
    public let label: String
    public let title: String
    public let body: String
    public let keys: [String]
  }

  public let id: String
  public let name: String
  public let about: String
  public let bytes: Int64
  public let remove: Removal?
}

public struct StorageChat: Decodable, Sendable, Hashable, Identifiable {
  public let key: String
  public let title: String
  public let updatedAt: String
  public let bytes: Int64
  public let screenshots: Int64

  public var id: String { key }
}

public struct StorageFiles: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let about: String
  public let bytes: Int64
}

public struct StorageRemoved: Decodable, Sendable, Hashable {
  public let view: StorageSnapshot
  public let kept: [String]
}

public enum StorageService {
  public static let view = Query<StorageSnapshot>.get(
    QueryKey("storage"), "/api/storage", fresh: .zero, saved: false)

  public static func remove(_ part: String, from keys: [String]) -> Mutation<StorageRemoved> {
    Mutation {
      try await $0.post(
        "/api/storage/\(VisorClient.escape(part))/remove", ["keys": keys], as: StorageRemoved.self,
        timeout: VisorClient.removalTimeout)
    }
    .settling { $0.set(view, $1.view) }
    .invalidating(ChatsService.archivedRoot)
  }
}
