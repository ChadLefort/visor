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

    public init(id: String, label: String, active: String?, windows: [Window]) {
      self.id = id
      self.label = label
      self.active = active
      self.windows = windows
    }

    public init(from decoder: any Decoder) throws {
      let container = try decoder.container(keyedBy: CodingKeys.self)

      id = try container.decode(String.self, forKey: .id)
      label = try container.decode(String.self, forKey: .label)
      active = try container.decodeIfPresent(String.self, forKey: .active)
      windows = try container.decodeIfPresent([Window].self, forKey: .windows) ?? []
    }

    private enum CodingKeys: String, CodingKey { case id, label, active, windows }

    public var name: String { label.isEmpty ? "Session" : label }
  }

  /// A window, which Rex shows as a tab, with its panes in layout order.
  public struct Window: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let label: String
    public let focused: String?
    public let zoomed: String?
    public let panes: [Pane]

    public init(id: String, label: String, focused: String?, zoomed: String?, panes: [Pane]) {
      self.id = id
      self.label = label
      self.focused = focused
      self.zoomed = zoomed
      self.panes = panes
    }
  }

  /// A terminal in a window, and where it sits as fractions of the window.
  public struct Pane: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let label: String
    /// x, y, width and height, each from 0 to 1.
    public let rect: [Double]
    /// Over the layout, like a popup.
    public let floating: Bool

    public init(id: String, label: String, rect: [Double], floating: Bool = false) {
      self.id = id
      self.label = label
      self.rect = rect
      self.floating = floating
    }
  }

  /// Whether a Rex server answered at all.
  public let available: Bool
  public let sessions: [Session]
  /// The owner's keys by action, like `split-right` or `popup:lazygit`, as their config binds them.
  public let keys: [String: [String]]
  /// The popups the owner's config binds, in its order.
  public let popups: [String]

  public init(available: Bool, sessions: [Session], keys: [String: [String]] = [:], popups: [String] = []) {
    self.available = available
    self.sessions = sessions
    self.keys = keys
    self.popups = popups
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    available = try container.decode(Bool.self, forKey: .available)
    sessions = try container.decode([Session].self, forKey: .sessions)
    keys = try container.decodeIfPresent([String: [String]].self, forKey: .keys) ?? [:]
    popups = try container.decodeIfPresent([String].self, forKey: .popups) ?? []
  }

  private enum CodingKeys: String, CodingKey { case available, sessions, keys, popups }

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
public struct RexAction: Encodable, Sendable, Equatable {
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

  public let action: Name
  /// The pane the phone shows, which a pane's action acts on.
  public var block: String?
  public var index: Int?
  public var name: String?
  /// The agent a new tab runs, and where it starts.
  public var agent: String?
  public var place: AgentPlace?

  public init(
    _ action: Name, block: String? = nil, index: Int? = nil, name: String? = nil, agent: String? = nil,
    place: AgentPlace? = nil
  ) {
    self.action = action
    self.block = block
    self.index = index
    self.name = name
    self.agent = agent
    self.place = place
  }

  /// Its key in the owner's keys: the action, or `popup:<name>`.
  public var keyName: String { action == .popup ? "popup:\(name ?? "")" : action.rawValue }
}

/// A terminal in a Rex session, through the Visor backend that runs beside it.
public struct RexConnection: Sendable {
  /// What a Rex terminal's stream says.
  public enum Output: Sendable, Equatable {
    /// The whole terminal as it is, in libghostty-vt's snapshot format. It comes first.
    case snapshot(Data)
    /// What the program printed since.
    case data(Data)
    /// The terminal's size on the Mac changed.
    case resize(columns: Int, rows: Int)
    /// The program exited or the terminal closed.
    case exit
  }

  public let client: VisorClient
  public let session: String
  public let block: String

  public init(client: VisorClient, session: String, block: String) {
    self.client = client
    self.session = session
    self.block = block
  }

  public static func sessions(_ client: VisorClient) async throws -> RexSessions {
    try await client.get("/api/rex/sessions")
  }

  /// Does what one of the owner's Rex keys does, and gives the pane to show after, if any.
  public static func act(
    _ client: VisorClient, session: String, _ action: RexAction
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

    let result: Result = try await client.post("/api/rex/sessions/\(session)/actions", action)

    return result.focus.map { ($0.session, $0.block) }
  }

  private func path(_ action: String) -> String { "/api/rex/blocks/\(session)/\(block)/\(action)" }

  public func output() -> AsyncThrowingStream<Output, any Error> {
    let events = client.events(path("events"))

    return AsyncThrowingStream { continuation in
      let task = Task {
        do {
          for try await event in events {
            guard let output = Self.output(from: event) else { continue }

            continuation.yield(output)

            if output == .exit { break }
          }

          continuation.finish()
        } catch {
          continuation.finish(throwing: error)
        }
      }

      continuation.onTermination = { _ in task.cancel() }
    }
  }

  static func output(from event: ServerSentEvent) -> Output? {
    nonisolated struct Size: Decodable {
      let cols: Int
      let rows: Int
    }

    switch event.event {
    case "snapshot": return Data(base64Encoded: event.data).map(Output.snapshot)
    case "data": return Data(base64Encoded: event.data).map(Output.data)
    case "resize":
      return (try? JSONDecoder().decode(Size.self, from: Data(event.data.utf8))).map {
        .resize(columns: $0.cols, rows: $0.rows)
      }
    case "exit": return .exit
    default: return nil
    }
  }

  /// Types into the terminal on the Mac.
  public func input(_ text: String) async throws {
    try await client.send(path("input"), ["data": text])
  }

  /// Asks for the terminal at the phone's size while the phone reads it; the Mac gets it back after.
  public func fit(columns: Int, rows: Int) async throws {
    try await client.send(path("fit"), ShellSize(columns: columns, rows: rows))
  }
}
