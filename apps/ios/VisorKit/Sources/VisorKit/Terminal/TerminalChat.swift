import Foundation

/// How a terminal chat harness stops a turn in progress.
public enum TerminalChatInterrupt: String, Decodable, Sendable, Equatable, CaseIterable {
  case escape
  case ctrlC = "ctrl-c"

  public var bytes: [UInt8] {
    switch self {
    case .escape: [0x1B]
    case .ctrlC: [0x03]
    }
  }
}

/// Whether the server has matched a transcript for a terminal pane yet.
public enum TerminalChatState: String, Decodable, Sendable, Equatable, CaseIterable {
  case ready, waiting, unsupported, ambiguous
}

/// One candidate transcript session on disk for a terminal pane.
public struct TerminalChatSession: Identifiable, Hashable, Decodable, Sendable {
  public let id: String
  public let title: String?
  public let updatedAt: String
  public let active: Bool
}

/// A live snapshot of an agent CLI's transcript running inside a terminal pane.
public struct TerminalChatSnapshot: Equatable, Decodable, Sendable {
  public let harness: String?
  public let mark: String
  public let name: String
  public let interrupt: TerminalChatInterrupt
  public let status: RexStatus
  public let sessionId: String?
  public let model: String?
  public let thinking: String?
  public let messages: [Message]
  public let tools: [LiveTool]
  public let hasEarlier: Bool
  public let candidates: [TerminalChatSession]
  public let state: TerminalChatState
  public let revision: Int
}

extension RexConnection {
  /// The SSE path for a Rex pane's terminal chat stream, with optional `sessionId` and `limit` query params.
  public static func chatPath(session: String, block: String, sessionId: String? = nil, limit: Int? = nil) -> String {
    let base = "/api/rex/blocks/\(VisorClient.escape(session))/\(VisorClient.escape(block))/chat/events"
    var query: [String] = []

    if let sessionId, !sessionId.isEmpty { query.append("sessionId=\(VisorClient.escape(sessionId))") }

    if let limit { query.append("limit=\(limit)") }

    return query.isEmpty ? base : "\(base)?\(query.joined(separator: "&"))"
  }

  /// Opens a `LiveStream` for a Rex pane's terminal chat transcript.
  public static func chatStream(
    _ client: VisorClient, session: String, block: String, sessionId: String? = nil, limit: Int? = nil
  ) -> LiveStream {
    LiveStream(client: client, path: chatPath(session: session, block: block, sessionId: sessionId, limit: limit))
  }

  /// Decodes a `chat_snapshot` (or `chat_delta`) SSE event into a `TerminalChatSnapshot`.
  public static func chatSnapshot(from event: ServerSentEvent) -> TerminalChatSnapshot? {
    let names = Contract.shared.terminal.chatEvents

    guard event.event == names.snapshot || event.event == names.delta else { return nil }

    return try? VisorClient.decoder.decode(TerminalChatSnapshot.self, from: Data(event.data.utf8))
  }
}
