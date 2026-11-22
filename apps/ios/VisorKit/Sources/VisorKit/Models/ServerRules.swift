import Foundation

/// How many pictures and files a message carries, and how large, as the server takes them.
public struct AttachmentLimits: Decodable, Sendable {
  public let images: Int
  /// A picture's most base64 characters.
  public let imageLength: Int
  public let files: Int
  public let fileBytes: Int

  public static var server: AttachmentLimits { Contract.shared.limits.attachments }
}

/// How long a todo's text, a linked ticket's summary, a coloured file and a GitHub picture's address
/// may be, how many links one todo or event keeps, how short a Home Assistant token may be, and what
/// a message carries, as the server takes them.
public struct ServerLimits: Decodable, Sendable {
  public let todoTitle: Int
  public let todoNotes: Int
  /// A web link's most characters, counted in UTF-16 as JavaScript counts them.
  public let webLink: Int
  public let links: Int
  public let ticketSummary: Int
  public let homeAssistantToken: Int
  let highlight: Int
  let githubImage: Int
  let attachments: AttachmentLimits

  public static var server: ServerLimits { Contract.shared.limits }
}

/// How often the heartbeat may check, how long it may stay quiet, and how much it's told, with what it
/// watches and how each check's outcome reads, as Settings words them.
public struct HeartbeatLimits: Decodable, Sendable {
  public struct Source: Decodable, Sendable {
    public let id: String
    public let label: String
  }

  public struct Defaults: Decodable, Sendable {
    public let every: Int
    public let quiet: Int
  }

  public let every: [Int]
  public let quiet: [Int]
  public let windows: Int
  public let instructions: Int
  /// In the order Settings lists them, which is the order the server keeps them in.
  public let sources: [Source]
  public let outcomes: [String: String]
  /// For a heartbeat that never set its own.
  public let defaults: Defaults

  public static var server: HeartbeatLimits { Contract.shared.heartbeat }
}

/// How often Settings may have Visor check Jira, and how often it does until the owner says, in ms.
public struct JiraInterval: Decodable, Sendable {
  public let defaultMs: Int
  public let minMs: Int
  public let maxMs: Int

  public static var server: JiraInterval { Contract.shared.jiraInterval }

  /// The whole minutes a stepper offers within that range.
  public var minutes: ClosedRange<Int> { max(1, minMs / 60_000)...(maxMs / 60_000) }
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
  case approval, question, review, event, todo, blocked, completed, other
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
