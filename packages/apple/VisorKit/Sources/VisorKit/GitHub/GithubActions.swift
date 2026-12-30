import Foundation

public enum GithubMergeStatus: String, OpenEnum, Sendable, CaseIterable {
  case clean, unstable, blocked, behind, conflicting, draft, unknown

  public init(unknown: String) { self = .unknown }
}

public enum GithubMergeMethod: String, Sendable, CaseIterable, Identifiable {
  case merge = "MERGE"
  case squash = "SQUASH"
  case rebase = "REBASE"

  public var id: String { rawValue }

  public var label: String { Contract.shared.github.mergeMethods[rawValue] ?? rawValue }
}

public struct GithubMerge: Decodable, Sendable, Hashable {
  public let methods: [String]
  public let preferred: String
  public let status: GithubMergeStatus
  public let bypass: Bool
  public let head: String

  public var choices: [GithubMergeMethod] { methods.compactMap(GithubMergeMethod.init(rawValue:)) }

  public var preferredChoice: GithubMergeMethod? {
    GithubMergeMethod(rawValue: preferred).flatMap { choices.contains($0) ? $0 : nil } ?? choices.first
  }
}

public enum GithubMergeOutcome: String, OpenEnum, Sendable, CaseIterable {
  case merged, enqueued, pending

  public init(unknown: String) { self = .merged }

  public var note: String? {
    switch self {
    case .merged: nil
    case .enqueued: "Added to the merge queue."
    case .pending: "GitHub is still merging. Pull to refresh in a moment."
    }
  }
}

public struct GithubMergeReadiness: Sendable, Equatable {
  public let reason: String?
  public let skippable: Bool

  public func allows(bypass: Bool) -> Bool { reason == nil || (skippable && bypass) }
}

extension GithubMerge {
  public static func parts(of number: Int, in stack: GithubStack?) -> [GithubStack.Part] {
    guard let stack, let place = stack.pulls.first(where: { $0.number == number }) else { return [] }

    return stack.pulls.filter { $0.state == .open && $0.position <= place.position }
  }

  public func readiness(number: Int, draft: Bool, base: String, parts: [GithubStack.Part]) -> GithubMergeReadiness {
    let own = waiting(draft: draft, base: base)
    let held = Self.held(by: parts, number: number)
    let reason = own ?? held?.reason
    let ownSkippable = own == nil || status == .blocked || status == .behind

    return GithubMergeReadiness(
      reason: reason, skippable: bypass && reason != nil && ownSkippable && (held?.skippable ?? true))
  }

  private func waiting(draft: Bool, base: String) -> String? {
    switch status {
    case .draft: draft ? "Drafts can’t be merged. Mark it ready for review first." : "Checking whether it can merge…"
    case .conflicting: "Resolve the conflicts with the base branch first."
    case .blocked: "Waiting on required reviews or checks."
    case .behind: "The branch is behind \(base). Update it on GitHub first."
    default: nil
    }
  }

  private static func held(by parts: [GithubStack.Part], number: Int) -> (reason: String, skippable: Bool)? {
    for part in parts where part.number != number {
      if part.draft { return ("\(part.number.issueReference) is a draft. Mark it ready for review first.", false) }

      if part.status == .conflicting {
        return ("\(part.number.issueReference) has conflicts with its base branch.", false)
      }

      if part.status == .blocked || part.status == .behind {
        return ("\(part.number.issueReference) is waiting on required reviews or checks.", true)
      }
    }

    return nil
  }
}

public enum GithubReviewEvent: String, Sendable, CaseIterable, Identifiable {
  case comment = "COMMENT"
  case approve = "APPROVE"
  case requestChanges = "REQUEST_CHANGES"

  public var id: String { rawValue }

  public var label: String { Contract.shared.github.reviewEvents[rawValue] ?? rawValue }

  // oxlint-disable-next-line visor/comments -- GitHub refuses an empty review unless it approves
  /// GitHub turns down an empty review unless it approves.
  public func accepts(_ body: String, comments: Int) -> Bool {
    self == .approve || comments > 0 || !body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
  }
}

public enum GithubPullStatusAction: String, Sendable, Identifiable {
  case ready, draft, close, reopen

  public var id: String { rawValue }

  public static func offered(state: PullState, draft: Bool, editable: Bool) -> [Self] {
    guard editable else { return [] }

    return switch state {
    case .merged: []
    case .closed: [.reopen]
    case .open: [draft ? .ready : .draft, .close]
    }
  }
}

extension GithubPull {
  public var statusActions: [GithubPullStatusAction] {
    GithubPullStatusAction.offered(state: state, draft: draft, editable: editable == true)
  }
}
