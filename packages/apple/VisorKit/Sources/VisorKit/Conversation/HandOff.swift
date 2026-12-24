public struct HandOff: Decodable, Sendable, Hashable, Identifiable {
  struct Instance: Decodable, Sendable, Hashable { let name: String }
  struct Chat: Decodable, Sendable, Hashable { let summary: String }
  struct Model: Decodable, Sendable, Hashable { let modelId: String }

  enum Status: String, Decodable, Sendable {
    case started, failed
  }

  public let id: String
  let instance: Instance
  let model: Model?
  let status: Status
  let chat: Chat?
  let continued: Bool?
  let error: String?

  public var instanceName: String { instance.name }
  public var askedForModel: Bool { model != nil }

  // oxlint-disable-next-line visor/comments -- mirrors the shared TypeScript rule
  /// As `couldNotStartOn` in `hand-offs.ts` says it.
  public var trouble: String {
    let words = Sentences.shared.handOffFailed
    let lead = continued == true ? words.carryOn.replacing("{chat}", with: chat?.summary ?? "") : words.start

    return "\(lead) \(instance.name): \(error ?? "")"
  }
}

extension Message {
  public func failedHandOffs(among all: [HandOff]) -> [HandOff] {
    (sendOutcome?.ids ?? []).compactMap { id in all.first { $0.id == id && $0.status == .failed } }
  }
}

extension VisorClient {
  public func retry(_ handOff: HandOff, of key: String, withoutModel: Bool) async throws {
    nonisolated struct Retry: Encodable {
      let id: String
      let withoutModel: Bool?
    }

    try await send(
      Self.conversationPath(key, "hand-offs/retry"), Retry(id: handOff.id, withoutModel: withoutModel ? true : nil))
  }
}
