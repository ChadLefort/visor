import Foundation

public struct GithubPullReview: Decodable, Sendable {
  public struct HotSpot: Decodable, Sendable {
    public let path: String
    public let additions: Int
    public let deletions: Int
    public let reasons: [String]
  }

  public let hotSpots: [HotSpot]
  public let patch: String
  public let truncated: Bool
}

// oxlint-disable-next-line visor/comments
/// A chat about a pull request, as the web's Ask Visor and Guided review start it. Its words, the
/// guide and the limits are copied from apps/app/src/web/github/pull-chat.ts, which builds them there.
public enum PullChat {
  private static let guidedReview = "Guided review of"
  private static let descriptionLimit = 3000
  // oxlint-disable-next-line visor/comments
  /// `MAX_MESSAGE_LENGTH` in packages/shared/src/chats/messages.ts, which the contract doesn't carry.
  private static let messageLimit = 20000

  private static let guide = [
    "Answer the first message with a guided review: the hot spots worth a human look, most important first.",
    "For each, link its file and lines as above, say in a sentence or two what changed and what to check.",
    "Skip what an agent can scan, like renames and mechanical edits, or list them together at the end. Keep it short.",
  ].joined(separator: " ")

  public static func isGuidedReview(_ chat: Ticket) -> Bool { chat.summary.hasPrefix(guidedReview) }

  public static func folder(_ repository: String, in projects: [Project]) -> String? {
    let name = repository.split(separator: "/").dropFirst().first.map(String.init)
    let matching = projects.filter { $0.name == name }

    return matching.count == 1 ? matching.first?.path : nil
  }

  public static func chat(
    _ detail: GithubPullDetail, review: GithubPullReview, guided: Bool, folder: String?
  )
    -> NewChat
  {
    let pull = detail.pull
    let first =
      guided
      ? "\(guidedReview) #\(pull.number) \(pull.title)\n\nWalk me through the hot spots worth a look, most important first."
      : "About #\(pull.number) \(pull.title)\n\nGive me a short overview to start."
    var chat = NewChat(content: first, links: NewChatLinks(tickets: [], pulls: [pull.url]), folder: folder)

    chat.context = context(detail, review: review, guided: guided)

    return chat
  }

  static func context(_ detail: GithubPullDetail, review: GithubPullReview, guided: Bool) -> String {
    let pull = detail.pull
    let description = detail.body.trimmingCharacters(in: .whitespacesAndNewlines)
    let spots = review.hotSpots.enumerated().map { index, spot in
      let reasons = spot.reasons.map { "; \($0)" }.joined()

      return
        "\(index + 1). \(spot.path) (+\(spot.additions) -\(spot.deletions)\(reasons)): \(diffAddress(pull, spot.path))"
    }

    let parts = [
      "This chat is about pull request #\(pull.number) \"\(pull.title)\" in \(pull.repository) (\(pull.url)) by \(pull.author), merging \(pull.branch) into \(pull.base), +\(pull.additions) -\(pull.deletions). Read more with `gh pr view \(pull.number) --repo \(pull.repository)` and `gh pr diff`. Don't comment, review or push on GitHub unless the owner asks.",
      description.isEmpty
        ? ""
        : "Its description:\n\n"
          + (description.count > descriptionLimit ? "\(description.prefix(descriptionLimit))…" : description),
      spots.isEmpty
        ? ""
        : "Changed files worth a human look, riskiest first (migrations, schema and public API, then churn, then size). Each opens in the owner's diff view; link a spot as a Markdown link to that address with `&line=N` added for the line in the new file, like [path:12-20](address&line=12).\n\n"
          + spots.joined(separator: "\n"),
      guided ? guide : "",
      "The diff\(review.truncated ? ", cut short; read the rest with gh pr diff" : ""):\n\n```diff\n\(review.patch)\n```",
    ]

    var length = 0

    // oxlint-disable-next-line visor/comments
    // The server counts length as JavaScript does, in UTF-16.
    return String(
      parts.filter { !$0.isEmpty }.joined(separator: "\n\n").prefix { character in
        length += character.utf16.count

        return length <= messageLimit
      })
  }

  private static func diffAddress(_ pull: GithubPull, _ path: String) -> String {
    "/github/\(pull.repository)/pull/\(pull.number)?tab=files&file=\(VisorClient.escape(path))"
  }
}

extension VisorClient {
  public func pullReview(_ repository: String, _ number: Int) async throws -> GithubPullReview {
    try await get(Self.pullPath(repository, number, "/review"))
  }
}
