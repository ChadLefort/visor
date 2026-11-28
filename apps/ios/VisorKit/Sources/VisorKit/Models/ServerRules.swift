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
  public let commitMessage: Int
  let modelProvider: Int
  let modelId: Int
  let attachments: AttachmentLimits

  public static var server: ServerLimits { Contract.shared.limits }
}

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

/// The server's notifications: their buttons, what an alert shows before and unless the phone opens
/// it, how it's sealed, and the push relay's paths the phone proves itself at.
public struct NotificationButtons: Decodable, Sendable {
  struct Placeholder: Decodable, Sendable {
    let title: String
  }

  struct Envelope: Decodable, Sendable {
    let info: String
    let aad: String
    let field: String
  }

  struct Relay: Decodable, Sendable {
    let challengePath: String
    let registerPath: String
  }

  public struct Actions: Decodable, Sendable {
    public let approve: String
    public let reply: String
    public let stop: String
    public let rexAllow: String
    public let rexDeny: String
    public let rexOption1: String
    public let rexOption2: String
    public let rexOption3: String
    public let rexReply: String
  }

  public let actions: Actions
  public let categories: [String: [String]]
  let placeholder: Placeholder
  let unreadableBody: String
  let envelope: Envelope
  let verifiedKey: String
  let relay: Relay

  public static var server: NotificationButtons { Contract.shared.notifications }
}

/// What a Needs you row asks of the owner.
public enum NeedKind: String, Codable, Sendable, CaseIterable {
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
