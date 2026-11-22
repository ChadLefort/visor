import Foundation

/// How many pictures and files a message carries, and how large, as the server takes them.
public struct AttachmentLimits: Decodable, Sendable {
  public let images: Int
  /// A picture's most base64 characters.
  public let imageLength: Int
  public let files: Int
  public let fileBytes: Int

  public static var server: AttachmentLimits { Contract.shared.attachments }
}

/// How long a todo's text and a linked ticket's summary may be, and how many links one todo or event
/// keeps, as the server takes them.
public struct ServerLimits: Decodable, Sendable {
  public let todoTitle: Int
  public let todoNotes: Int
  /// A web link's most characters, counted in UTF-16 as JavaScript counts them.
  public let webLink: Int
  public let links: Int
  public let ticketSummary: Int

  public static var server: ServerLimits { Contract.shared.limits }
}

/// How often the heartbeat may check, how long it may stay quiet, and how much it's told.
public struct HeartbeatLimits: Decodable, Sendable {
  public let every: [Int]
  public let quiet: [Int]
  public let windows: Int
  public let instructions: Int

  public static var server: HeartbeatLimits { Contract.shared.heartbeat }
}

/// The shares past which a usage or context ring warns in yellow, then in red, as the web colours them.
public struct FullnessLevels: Decodable, Sendable {
  public let warn: Double
  public let near: Double

  public static var usage: FullnessLevels { Contract.shared.levels.usage }
  public static var context: FullnessLevels { Contract.shared.levels.context }
}

struct Levels: Decodable, Sendable {
  let usage: FullnessLevels
  let context: FullnessLevels
}

/// The buttons on each kind of notification the server sends, by the id the app gives each.
public struct NotificationButtons: Decodable, Sendable {
  public struct Actions: Decodable, Sendable {
    public let approve: String
    public let reply: String
    public let stop: String
  }

  public let actions: Actions
  /// Each category's buttons in order, by their names in `actions`.
  public let categories: [String: [String]]

  public static var server: NotificationButtons { Contract.shared.notifications }
}

/// What a Needs you row asks of the owner.
public enum NeedKind: String, Sendable, CaseIterable {
  case approval, question, review, event, todo, blocked, other
}

extension NeedRow {
  public var need: NeedKind { NeedKind(rawValue: kind) ?? .other }
}

/// The spans a server's charts cover, shortest first.
public enum ServerRanges {
  public static var all: [String] { Contract.shared.serverRanges }
}

/// A Jira issue's key, like TEST-428, as the server reads one.
public enum JiraKey {
  public static func matches(_ text: String) -> Bool {
    Contract.regex(Contract.shared.jiraKey).map { text.wholeMatch(of: $0) != nil } ?? false
  }
}
