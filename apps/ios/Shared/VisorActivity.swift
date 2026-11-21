import ActivityKit
import Foundation

/// The running item on the Lock Screen and in the Dynamic Island.
nonisolated struct VisorActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    /// The stage it's in, like "Implement", or "Working" for a chat.
    var stage: String
    /// Where that stage falls among the item's stages, for the progress segments.
    var stageIndex: Int
    var stageCount: Int
    /// "running", "approval", "blocked", "question" or "done", which ends the activity.
    var status: String
    /// What the agent is doing, or what it needs from the owner.
    var detail: String
    /// When it started, in seconds since 1970, as the server's pushes send it. A `Date` would decode
    /// a pushed number as seconds since 2001.
    var startedAt: TimeInterval

    var started: Date { Date(timeIntervalSince1970: startedAt) }
  }

  let key: String
  let title: String
  /// The key a person reads, like TEST-430; none for a chat.
  let shownKey: String?
}
