import Foundation

public struct GithubPullChat: Decodable, Sendable {
  public let content: String
  public let context: String
  public let folder: String?

  public func start(about pull: GithubPull) -> NewChat {
    var chat = NewChat(content: content, links: NewChatLinks(tickets: [], pulls: [pull.url]), folder: folder)

    chat.context = context

    return chat
  }
}

public enum PullChat {
  public static func isGuidedReview(_ chat: Ticket) -> Bool {
    chat.summary.hasPrefix(Contract.shared.github.guidedReview)
  }
}

extension VisorClient {
  public func pullChat(_ repository: String, _ number: Int, guided: Bool) async throws -> GithubPullChat {
    try await get(Self.path(Self.pullPath(repository, number, "/chat"), ["kind": guided ? "guided" : "ask"]))
  }
}
