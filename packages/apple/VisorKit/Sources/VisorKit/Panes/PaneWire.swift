import Foundation

public struct PaneCommand: Decodable, Equatable, Sendable {
  public enum Action: String, Decodable, CaseIterable, Sendable {
    case list, open, split, focus, close, float, maximize, dock
  }

  public enum Content: String, Codable, CaseIterable, Sendable {
    case chat, place, conversation, terminal, page, file, link
  }

  public enum Direction: String, Decodable, Sendable {
    case right, down, replace
  }

  public let action: Action
  public let content: Content?
  public let place: String?
  public let conversation: String?
  public let url: String?
  public let directory: String?
  public let file: String?
  public let path: String?
  public let direction: Direction?
  public let pane: PaneID?
  public let workspace: String?
  public let focus: Bool?
}

public struct SentPaneCommand: Decodable, Equatable, Sendable {
  public let id: String
  public let command: PaneCommand
  private let expiresAt: Double

  // oxlint-disable-next-line visor/comments -- the server stops waiting at expiresAt and tells the model the outcome is uncertain
  /// Whether the server has given up on it and told the model so, after which doing it would surprise both.
  public func lapsed(at now: Date = .now) -> Bool { now.timeIntervalSince1970 * 1000 > expiresAt }

  public init?(_ event: ServerSentEvent) {
    guard event.event == PaneHostRules.shared.command,
      let sent = try? JSONDecoder().decode(Self.self, from: Data(event.data.utf8))
    else { return nil }

    self = sent
  }
}

public struct PanesAnswer: Codable, Equatable, Sendable {
  public struct Named: Codable, Equatable, Sendable {
    public let name: String

    public init(name: String) { self.name = PanesAnswer.cut(name) }
  }

  public struct Workspace: Codable, Equatable, Sendable {
    public let id: String
    public let name: String
    public let panes: Int?

    public init(id: String, name: String, panes: Int? = nil) {
      self.id = id
      self.name = PanesAnswer.cut(name)
      self.panes = panes
    }
  }

  public struct Frame: Codable, Equatable, Sendable {
    public let x: Double
    public let y: Double
    public let width: Double
    public let height: Double

    public init(_ frame: CGRect, in room: CGRect) {
      func share(_ length: Double, of whole: Double) -> Double {
        whole > 0 ? min(1, max(0, (length / whole * 1000).rounded() / 1000)) : 0
      }

      x = share(frame.minX - room.minX, of: room.width)
      y = share(frame.minY - room.minY, of: room.height)
      width = share(frame.width, of: room.width)
      height = share(frame.height, of: room.height)
    }
  }

  public struct Pane: Codable, Equatable, Sendable {
    public enum Kind: String, Codable, CaseIterable, Sendable {
      case empty, chat, place, conversation, terminal, page, file, link, rex
    }

    public let id: PaneID
    public let number: Int
    public let kind: Kind
    public let title: String
    public let detail: String?
    public let frame: Frame
    public let focused: Bool
    public let maximized: Bool
    public let floating: Bool

    public init(
      id: PaneID, number: Int, kind: Kind, title: String, detail: String?, frame: Frame, focused: Bool,
      maximized: Bool, floating: Bool
    ) {
      self.id = id
      self.number = number
      self.kind = kind
      self.title = PanesAnswer.cut(title)
      self.detail = detail.map(PanesAnswer.cut)
      self.frame = frame
      self.focused = focused
      self.maximized = maximized
      self.floating = floating
    }
  }

  public let window: Named
  public let workspace: Workspace
  public let workspaces: [Workspace]
  public let panes: [Pane]
  public var changed: PaneID?

  public init(window: String, workspace: Workspace, workspaces: [Workspace], panes: [Pane], changed: PaneID? = nil) {
    self.window = Named(name: window)
    self.workspace = workspace
    self.workspaces = workspaces
    self.panes = panes
    self.changed = changed
  }

  static func cut(_ text: String) -> String { String(text.prefix(PaneHostRules.shared.textLength)) }

  // oxlint-disable-next-line visor/comments -- web addresses carry sign-in tokens in their query and fragment
  /// A web page's address without its query and fragment, which can hold a token.
  public static func address(_ url: URL) -> String {
    guard var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return url.host() ?? "" }

    parts.query = nil
    parts.fragment = nil
    parts.user = nil
    parts.password = nil

    return parts.string ?? url.host() ?? ""
  }
}

public enum PaneOutcome: Encodable, Equatable, Sendable {
  case layout(PanesAnswer)
  case refused(String)

  private enum Keys: CodingKey {
    case error
  }

  public func encode(to encoder: any Encoder) throws {
    switch self {
    case .layout(let layout): try layout.encode(to: encoder)
    case .refused(let message):
      var container = encoder.container(keyedBy: Keys.self)

      try container.encode(message, forKey: .error)
    }
  }
}

struct PaneHostRules: Decodable, Sendable {
  let events: String
  let active: String
  let result: String
  let shells: String
  let command: String
  let actions: [String]
  let contents: [String]
  let kinds: [String]
  let textLength: Int

  static var shared: PaneHostRules { Contract.shared.paneHost }
}

extension VisorClient {
  private struct Host: Encodable {
    let host: String
  }

  private struct Result: Encodable {
    let id: String
    let host: String
    let output: PaneOutcome
  }

  public func paneCommands(host: UUID) -> LiveStream {
    LiveStream(client: self, path: Self.path(PaneHostRules.shared.events, ["host": host.uuidString.lowercased()]))
  }

  public func usingPanes(host: UUID) async throws {
    try await send(PaneHostRules.shared.active, Host(host: host.uuidString.lowercased()))
  }

  public func answer(_ command: SentPaneCommand, host: UUID, _ outcome: PaneOutcome) async throws {
    try await send(
      PaneHostRules.shared.result, Result(id: command.id, host: host.uuidString.lowercased(), output: outcome))
  }
}
