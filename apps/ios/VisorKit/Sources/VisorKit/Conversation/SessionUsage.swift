import Foundation

public struct SessionUsage: Decodable, Sendable, Hashable {
  public struct Model: Decodable, Sendable, Hashable, Identifiable {
    public let provider: String
    public let modelId: String
    public let tokens: Double
    public let costLabel: String?

    public var id: String { "\(provider)/\(modelId)" }
  }

  public let input: Double
  public let output: Double
  public let cacheRead: Double
  public let cacheWrite: Double
  public let reasoning: Double?
  public let costLabel: String?
  public let cacheHitPercent: Double?
  public let models: [Model]
}

public struct CacheMisses: Decodable, Sendable, Hashable {
  public let count: Int
  public let cost: Double
  public let costLabel: String
}

extension VisorClient {
  public func cacheMisses(_ key: String) async throws -> CacheMisses {
    try await get(Self.conversationPath(key, "cache-misses"))
  }
}
