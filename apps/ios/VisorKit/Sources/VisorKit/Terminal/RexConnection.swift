import Foundation

/// The Rex sessions on Visor's own machine with their tabs and panes, and the owner's keys for what
/// the phone can do with them, from `GET /api/rex/sessions`.
public struct RexSessions: Decodable, Sendable, Equatable {
  public struct Session: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let label: String
    /// The tab Rex shows.
    public let active: String?
    public let windows: [Window]

    public var name: String { label.isEmpty ? "Session" : label }
  }

  /// A window, which Rex shows as a tab, with its panes in layout order.
  public struct Window: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let label: String
    public let focused: String?
    public let zoomed: String?
    public let panes: [Pane]
  }

  /// A terminal in a window, and where it sits as fractions of the window.
  public struct Pane: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let label: String
    /// x, y, width and height, each from 0 to 1.
    public let rect: [Double]
    /// Over the layout, like a popup.
    public let floating: Bool
  }

  /// Whether a Rex server answered at all.
  public let available: Bool
  public let sessions: [Session]
  /// The owner's keys by action, like `split-right` or `popup:lazygit`, as their config binds them.
  public let keys: [String: [String]]
  /// The popups the owner's config binds, in its order.
  public let popups: [String]

  /// Where a pane is: its session, its tab, and its place among the tab's panes.
  public func locate(_ block: String) -> (session: Session, window: Window, index: Int)? {
    for session in sessions {
      for window in session.windows {
        if let index = window.panes.firstIndex(where: { $0.id == block }) { return (session, window, index) }
      }
    }

    return nil
  }

  /// The pane Rex shows in a session: its active tab's focused pane.
  public func focused(in session: String) -> String? {
    guard let found = sessions.first(where: { $0.id == session }) else { return nil }

    let window = found.windows.first { $0.id == found.active } ?? found.windows.first

    return window?.focused ?? window?.panes.first?.id
  }
}

/// Keys as the owner's Rex config names them, written short: `["ctrl+b", "shift+5"]` is `^b,%`.
public enum RexKeys {
  private static let shifted: [String: String] = [
    "1": "!", "2": "@", "3": "#", "4": "$", "5": "%", "6": "^", "7": "&", "8": "*", "9": "(", "0": ")",
    "-": "_", "=": "+", "[": "{", "]": "}", "\\": "|", ";": ":", "'": "\"", ",": "<", ".": ">", "/": "?",
    "`": "~", "tab": "⇤",
  ]

  private static let named: [String: String] = [
    "tab": "⇥", "enter": "⏎", "escape": "⎋", "esc": "⎋", "space": "␣", "backspace": "⌫", "up": "↑",
    "down": "↓", "left": "←", "right": "→",
  ]

  public static func display(_ keys: [String]) -> String {
    keys.map(press).joined(separator: ",")
  }

  // One press: its modifiers as ^, ⌥ and ⌘, and Shift folded into the character it types.
  private static func press(_ key: String) -> String {
    var parts = key.split(separator: "+", omittingEmptySubsequences: false).map(String.init)

    // A key that is itself +, like "shift++", leaves two empty parts at the end.
    if parts.count > 1, parts.last == "" { parts = parts.dropLast(2) + ["+"] }

    var base = parts.last ?? key
    var prefix = ""

    for modifier in parts.dropLast() {
      switch modifier {
      case "ctrl": prefix += "^"
      case "alt", "opt": prefix += "⌥"
      case "cmd", "super": prefix += "⌘"
      case "shift": base = shifted[base] ?? (base.count == 1 ? base.uppercased() : "⇧" + base)
      default: prefix += modifier + "+"
      }
    }

    return prefix + (named[base] ?? base)
  }
}

/// What the phone asks Rex to do, as one of the owner's keys does on the Mac.
public enum RexAction: Sendable, Equatable {
  case splitRight, splitDown, close, zoom, balance, nextPane, previousPane, newTab, newSession
  case nextTab, previousTab
  /// The tab to go to, from 1.
  case goToTab(Int)
  /// The popup to open or close, by its name in the owner's config.
  case popup(String)
  /// The agent a new tab runs, and where it starts.
  case newAgent(agent: String, place: AgentPlace)

  public enum Name: String, Encodable, Sendable, CaseIterable {
    case splitRight = "split-right"
    case splitDown = "split-down"
    case close, zoom, balance
    case nextPane = "next-pane"
    case previousPane = "previous-pane"
    case newTab = "new-tab"
    case nextTab = "next-tab"
    case previousTab = "previous-tab"
    case goToTab = "go-to-tab"
    case newSession = "new-session"
    case popup
    case newAgent = "new-agent"
  }

  public var name: Name {
    switch self {
    case .splitRight: .splitRight
    case .splitDown: .splitDown
    case .close: .close
    case .zoom: .zoom
    case .balance: .balance
    case .nextPane: .nextPane
    case .previousPane: .previousPane
    case .newTab: .newTab
    case .newSession: .newSession
    case .nextTab: .nextTab
    case .previousTab: .previousTab
    case .goToTab: .goToTab
    case .popup: .popup
    case .newAgent: .newAgent
    }
  }

  /// Its key in the owner's keys: the action, or `popup:<name>`.
  public var keyName: String {
    if case .popup(let name) = self { return "popup:\(name)" }

    return name.rawValue
  }

  /// The request for it. A pane's action acts on `block`, the pane the phone shows; a tab's
  /// doesn't take one.
  func request(block: String) -> some Encodable {
    nonisolated struct Request: Encodable {
      let action: Name
      var block: String?
      var index: Int?
      var name: String?
      var agent: String?
      var place: AgentPlace?
    }

    switch self {
    case .nextTab, .previousTab: return Request(action: name)
    case .goToTab(let index): return Request(action: name, index: index)
    case .popup(let popup): return Request(action: name, block: block, name: popup)
    case .newAgent(let agent, let place): return Request(action: name, block: block, agent: agent, place: place)
    default: return Request(action: name, block: block)
    }
  }
}

/// A terminal in a Rex session, through the Visor backend that runs beside it.
public struct RexConnection: TerminalTransport {
  public let client: VisorClient
  public let session: String
  public let block: String

  public init(client: VisorClient, session: String, block: String) {
    self.client = client
    self.session = session
    self.block = block
  }

  public var mirrored: Bool { true }

  public static func sessions(_ client: VisorClient) async throws -> RexSessions {
    try await client.get("/api/rex/sessions")
  }

  /// Does what one of the owner's Rex keys does, and gives the pane to show after, if any.
  public static func act(
    _ client: VisorClient, session: String, block: String, _ action: RexAction
  ) async throws -> (
    session: String, block: String
  )? {
    nonisolated struct Result: Decodable {
      struct Focus: Decodable {
        let session: String
        let block: String
      }

      let focus: Focus?
    }

    let result: Result = try await client.post(
      "/api/rex/sessions/\(session)/actions", action.request(block: block))

    return result.focus.map { ($0.session, $0.block) }
  }

  private func path(_ action: String) -> String { "/api/rex/blocks/\(session)/\(block)/\(action)" }

  public func connect(_ size: TerminalSize) async throws -> AsyncThrowingStream<TerminalOutput, any Error> {
    client.terminalOutput(path("events")) { event, _ in Self.output(from: event) }
  }

  static func output(from event: ServerSentEvent) -> TerminalOutput? {
    nonisolated struct Size: Decodable {
      let cols: Int
      let rows: Int
    }

    switch event.kind {
    case .snapshot: return Data(base64Encoded: event.data).map(TerminalOutput.snapshot)
    case .data: return Data(base64Encoded: event.data).map(TerminalOutput.data)
    case .resize:
      return (try? JSONDecoder().decode(Size.self, from: Data(event.data.utf8))).map {
        .resize(columns: $0.cols, rows: $0.rows)
      }
    case .exit: return .exit
    default: return nil
    }
  }

  /// Types into the terminal on the Mac.
  public func input(_ text: String) async throws {
    try await client.send(path("input"), ["data": text])
  }

  /// Asks for the terminal at the phone's size while the phone reads it; the Mac gets it back after.
  /// Visor fits the stream the phone has open, so this comes after `connect`.
  public func resize(_ size: TerminalSize) async throws {
    try await client.send(path("fit"), size)
  }
}
