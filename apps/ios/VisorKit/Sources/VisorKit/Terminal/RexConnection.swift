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
    public let panes: [Pane]

    public var shown: String? { focused ?? panes.first?.id }

    public func name(_ number: Int) -> String {
      let pane = panes.first { $0.id == shown }?.label ?? ""

      return [label, pane].first { !$0.isEmpty } ?? "Tab \(number)"
    }

    public var paneCount: String { panes.count == 1 ? "1 pane" : "\(panes.count) panes" }
  }

  /// A terminal in a window, and where it sits as fractions of the window.
  public struct Pane: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let label: String
    public let program: String?
    public let status: RexStatus
    /// x, y, width and height, each from 0 to 1.
    public let rect: [Double]
    /// Over the layout, like a popup.
    public let floating: Bool

    public func name(_ number: Int) -> String { label.isEmpty ? "Pane \(number)" : label }
  }

  public struct Spot: Sendable, Equatable {
    public let session: Session
    public let window: Window
    public let index: Int

    public var pane: Pane { window.panes[index] }

    public var tabNumber: Int? { session.windows.firstIndex { $0.id == window.id }.map { $0 + 1 } }

    public var title: String {
      [session.name, tabNumber.map { "tab \($0)" }, pane.label.isEmpty ? nil : pane.label]
        .compactMap { $0 }.joined(separator: " · ")
    }
  }

  /// Whether a Rex server answered at all.
  public let available: Bool
  public let sessions: [Session]
  /// The owner's keys by action, like `split-right` or `popup:lazygit`, as their config binds them.
  public let keys: [String: [String]]
  /// The popups the owner's config binds, in its order.
  public let popups: [String]

  public func locate(_ block: String) -> Spot? {
    for session in sessions {
      for window in session.windows {
        if let index = window.panes.firstIndex(where: { $0.id == block }) {
          return Spot(session: session, window: window, index: index)
        }
      }
    }

    return nil
  }

  /// The pane Rex shows in a session: its active tab's focused pane.
  public func focused(in session: String) -> String? {
    guard let found = sessions.first(where: { $0.id == session }) else { return nil }

    let window = found.windows.first { $0.id == found.active } ?? found.windows.first

    return window?.shown
  }
}

public struct RexScreen: Decodable, Sendable {
  public let columns: Int
  public let rows: Int
  /// Escape sequences, starting at a line.
  public let vt: String
}

public enum RexStatus: String, Decodable, Sendable, CaseIterable {
  case blocked, working, error, done, idle

  public init(from decoder: any Decoder) throws {
    self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .idle
  }

  public var label: String? {
    switch self {
    case .blocked: "Needs you"
    case .working: "Working"
    case .error: "Failed"
    case .done: "Done"
    case .idle: nil
    }
  }
}

/// Keys as the owner's Rex config names them, in words: `["ctrl+b", "shift+5"]` is `ctrl b, %`.
public enum RexKeys {
  private static let shifted: [String: String] = [
    "1": "!", "2": "@", "3": "#", "4": "$", "5": "%", "6": "^", "7": "&", "8": "*", "9": "(", "0": ")",
    "-": "_", "=": "+", "[": "{", "]": "}", "\\": "|", ";": ":", "'": "\"", ",": "<", ".": ">", "/": "?",
    "`": "~",
  ]

  private static let named: [String: String] = [
    "enter": "return", "escape": "esc",
  ]

  public static func display(_ keys: [String]) -> String {
    keys.map(press).joined(separator: ", ")
  }

  // One press: its modifiers as words, and Shift folded into the character it types.
  private static func press(_ key: String) -> String {
    var parts = key.split(separator: "+", omittingEmptySubsequences: false).map(String.init)

    // A key that is itself +, like "shift++", leaves two empty parts at the end.
    if parts.count > 1, parts.last == "" { parts = parts.dropLast(2) + ["+"] }

    var base = parts.last ?? key
    var prefix = ""

    for modifier in parts.dropLast() {
      switch modifier {
      case "ctrl": prefix += "ctrl "
      case "alt", "opt": prefix += "alt "
      case "cmd", "super": prefix += "cmd "
      case "shift": base = shifted[base] ?? (base.count == 1 ? base.uppercased() : "shift " + (named[base] ?? base))
      default: prefix += modifier + " "
      }
    }

    return prefix + (named[base] ?? base)
  }
}

/// What the phone asks Rex to do, as one of the owner's keys does on the Mac.
public enum RexAction: Sendable, Equatable {
  case command(RexCommand)
  /// The tab to go to, from 1.
  case goToTab(Int)
  /// The popup to open or close, by its name in the owner's config.
  case popup(String)
  /// The agent a new tab runs, and where it starts.
  case newAgent(agent: String, place: AgentPlace)
  case closeSession
  /// A new name for the session; an empty one gives back the name Rex chose.
  case renameSession(String)
  case closeWindow(String)
  case renameWindow(String, label: String)
  /// A pane moves into a split beside another, on the side of it the pane was dropped on.
  case movePane(String, onto: String, side: RexDropSide)
  /// A pane leaves its tab's split for a tab of its own.
  case breakOut(String)

  public var name: String {
    switch self {
    case .command(let command): command.rawValue
    case .goToTab: "go-to-tab"
    case .popup: "popup"
    case .newAgent: "new-agent"
    case .closeSession: "close-session"
    case .renameSession: "rename-session"
    case .closeWindow: "close-window"
    case .renameWindow: "rename-window"
    case .movePane: "move-pane"
    case .breakOut: "break-out"
    }
  }

  /// Its key in the owner's keys: the action, or `popup:<name>`.
  public var keyName: String {
    if case .popup(let name) = self { return "popup:\(name)" }

    return name
  }

  /// The request for it. A pane's action acts on `block`, the pane the phone shows; a tab's
  /// doesn't take one.
  func request(block: String?) -> some Encodable {
    nonisolated struct Request: Encodable {
      let action: String
      var block: String?
      var index: Int?
      var name: String?
      var agent: String?
      var place: AgentPlace?
      var window: String?
      var label: String?
      var target: String?
      var side: RexDropSide?
    }

    switch self {
    case .command(let command): return Request(action: name, block: command.onTab ? nil : block)
    case .goToTab(let index): return Request(action: name, index: index)
    case .popup(let popup): return Request(action: name, block: block, name: popup)
    case .newAgent(let agent, let place): return Request(action: name, block: block, agent: agent, place: place)
    case .closeSession: return Request(action: name)
    case .renameSession(let label): return Request(action: name, label: label)
    case .closeWindow(let window): return Request(action: name, window: window)
    case .renameWindow(let window, let label): return Request(action: name, window: window, label: label)
    case .movePane(let pane, let target, let side):
      return Request(action: name, block: pane, target: target, side: side)
    case .breakOut(let pane): return Request(action: name, block: pane)
    }
  }
}

/// The side of a pane another is dropped on, which the dropped one takes in their split.
public enum RexDropSide: String, Encodable, Sendable, CaseIterable {
  case left, right, top, bottom

  public init(nearest point: CGPoint, in size: CGSize) {
    let x = size.width > 0 ? point.x / size.width : 0.5
    let y = size.height > 0 ? point.y / size.height : 0.5
    let edges: [(RexDropSide, Double)] = [(.left, x), (.right, 1 - x), (.top, y), (.bottom, 1 - y)]

    self = edges.min { $0.1 < $1.1 }?.0 ?? .right
  }
}

/// The actions that take nothing but the pane on screen, in the order the snippets panel shows them.
public enum RexCommand: String, Sendable, CaseIterable {
  case splitRight = "split-right"
  case splitDown = "split-down"
  case zoom, balance
  case previousPane = "previous-pane"
  case nextPane = "next-pane"
  case close
  case newTab = "new-tab"
  case previousTab = "previous-tab"
  case nextTab = "next-tab"
  case newSession = "new-session"

  /// A tab's action, which acts on the session's tab rather than a pane.
  var onTab: Bool { self == .nextTab || self == .previousTab }

  public var destructive: Bool { self == .close }

  public var title: String {
    switch self {
    case .splitRight: "split right"
    case .splitDown: "split down"
    case .zoom: "zoom"
    case .balance: "balance"
    case .previousPane: "prev pane"
    case .nextPane: "next pane"
    case .close: "close pane"
    case .newTab: "new tab"
    case .previousTab: "prev tab"
    case .nextTab: "next tab"
    case .newSession: "new session"
    }
  }

  public var symbol: String {
    switch self {
    case .splitRight: "rectangle.split.2x1"
    case .splitDown: "rectangle.split.1x2"
    case .zoom: "arrow.up.left.and.arrow.down.right"
    case .balance: "equal.square"
    case .previousPane: "arrow.left.square"
    case .nextPane: "arrow.right.square"
    case .close: "xmark.square"
    case .newTab: "plus.square.on.square"
    case .previousTab: "chevron.left.square"
    case .nextTab: "chevron.right.square"
    case .newSession: "rectangle.stack.badge.plus"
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

  public static func statusStream(_ client: VisorClient) -> LiveStream {
    LiveStream(client: client, path: "/api/rex/events")
  }

  public static func status(from event: ServerSentEvent) -> (block: String, status: RexStatus)? {
    nonisolated struct Change: Decodable {
      let block: String
      let status: RexStatus
    }

    guard event.kind == .status else { return nil }

    return (try? JSONDecoder().decode(Change.self, from: Data(event.data.utf8))).map { ($0.block, $0.status) }
  }

  private nonisolated struct Shown: Decodable {
    struct Focus: Decodable {
      let session: String
      let block: String
    }

    let focus: Focus?

    var pane: (session: String, block: String)? { focus.map { ($0.session, $0.block) } }
  }

  public static func act(
    _ client: VisorClient, session: String, block: String?, _ action: RexAction
  ) async throws -> (session: String, block: String)? {
    let shown: Shown = try await client.post(
      "/api/rex/sessions/\(session)/actions", action.request(block: block))

    return shown.pane
  }

  public static func startSession(
    _ client: VisorClient, agent: (id: String, place: AgentPlace)? = nil
  ) async throws -> (session: String, block: String)? {
    nonisolated struct Agent: Encodable {
      let agent: String
      let place: AgentPlace
    }
    nonisolated struct Request: Encodable { let agent: Agent? }

    let shown: Shown = try await client.post(
      "/api/rex/sessions", Request(agent: agent.map { Agent(agent: $0.id, place: $0.place) }))

    return shown.pane
  }

  /// The end of a pane's output, which redraws its screen at its size, for a card that shows it.
  public static func screen(_ client: VisorClient, session: String, block: String) async throws -> RexScreen {
    try await client.get("/api/rex/blocks/\(session)/\(block)/screen")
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

  public func input(_ text: String) async throws {
    try await client.send(path("input"), ["data": text])
  }

  /// Asks for the terminal at the phone's size while the phone reads it; the Mac gets it back after.
  public func resize(_ size: TerminalSize) async throws {
    try await client.send(path("fit"), size)
  }
}
