import Foundation

public struct GithubPullChat: Decodable, Sendable {
  public let content: String
  public let context: String
  public let folder: String?

  public func start(about pull: GithubPull, guided: Bool) -> NewChat {
    let links: NewChatLinks? =
      guided ? NewChatLinks(guidedReview: pull.url) : NewChatLinks(tickets: [], pulls: [pull.url])
    var chat = NewChat(content: content, links: links, folder: folder)

    chat.context = context

    return chat
  }
}

public enum PullChat {
  public static func isGuidedReview(_ chat: Ticket, of pull: String) -> Bool {
    chat.pulls.contains { $0.url == pull && $0.guidedReview == true }
  }
}

extension VisorClient {
  public func pullChat(_ repository: String, _ number: Int, guided: Bool) async throws -> GithubPullChat {
    try await get(Self.path(Self.pullPath(repository, number, "/chat"), ["kind": guided ? "guided" : "ask"]))
  }
}
