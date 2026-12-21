import Foundation

public struct RexSessions: Decodable, Sendable, Equatable {
  public struct Session: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let label: String
    public let active: String?
    public let windows: [Window]

    public static let unnamed = "Session"

    public var name: String { label.isEmpty ? Self.unnamed : label }

    public var focused: String? { (windows.first { $0.id == active } ?? windows.first)?.shown }
  }

  public struct Window: Decodable, Sendable, Equatable, Identifiable {
    public let id: String
    public let label: String
    public let focused: String?
    public let zoomed: String?
    public let layout: RexSplit?
    public let panes: [Pane]

    public init(
      id: String, label: String, focused: String?, zoomed: String? = nil, layout: RexSplit?, panes: [Pane]
    ) {
      self.id = id
      self.label = label
      self.focused = focused
      self.zoomed = zoomed
      self.layout = layout
      self.panes = panes
    }

    public var shown: String? { focused ?? panes.first?.id }

    public func name(_ number: Int) -> String { label.isEmpty ? unnamed(number) : label }

    public func unnamed(_ number: Int) -> String {
      let pane = panes.first { $0.id == shown }?.label ?? ""

      return pane.isEmpty ? "Tab \(number)" : pane
    }

    public var paneCount: String { panes.count == 1 ? "1 pane" : "\(panes.count) panes" }

    public var runningPrograms: [String] {
      let shells = Set(Contract.shared.terminal.rexShellPrograms)
      var seen: Set<String> = []
      var programs: [String] = []

      for pane in panes {
        guard let program = pane.program?.trimmingCharacters(in: .whitespacesAndNewlines),
          !program.isEmpty, !shells.contains(program.lowercased()), seen.insert(program).inserted
        else { continue }

        programs.append(program)
      }

      return programs
    }
  }

  public struct Pane: Decodable, Sendable, Equatable, Identifiable {
    public let paneKey: String
    public let id: String
    public let label: String
    public let program: String?
    public let chatHarness: String?
    public let status: RexStatus
    public let rect: [Double]
    public let floating: Bool

    public func name(_ number: Int) -> String { label.isEmpty ? unnamed(number) : label }

    public func unnamed(_ number: Int) -> String { "Pane \(number)" }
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

  public let available: Bool
  public let sessions: [Session]
  public let keys: [String: [String]]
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

  public func focused(in session: String) -> String? { sessions.first { $0.id == session }?.focused }
}

public struct RexScreen: Decodable, Sendable {
  public let columns: Int
  public let rows: Int
  public let vt: String
}

public enum RexRespondAction: Sendable, Equatable {
  case allow
  case deny
  case option(Int)
  case reply(String)

  nonisolated struct Body: Encodable {
    let kind: String
    let promptId: String
    var index: Int?
    var text: String?
  }

  func body(promptId: String) -> Body {
    switch self {
    case .allow: Body(kind: "allow", promptId: promptId)
    case .deny: Body(kind: "deny", promptId: promptId)
    case .option(let index): Body(kind: "option", promptId: promptId, index: index)
    case .reply(let text): Body(kind: "reply", promptId: promptId, text: text)
    }
  }
}

public struct RexRespondResult: Decodable, Sendable, Equatable {
  public let ok: Bool
  public let stale: Bool?
}

public enum RexStatus: String, OpenEnum, Sendable, CaseIterable {
  case blocked, working, error, done, idle

  public init(unknown: String) { self = .idle }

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

public enum RexAction: Sendable, Equatable {
  case command(RexCommand)
  case goToTab(Int)
  case popup(String)
  case newAgent(agent: String, place: AgentPlace)
  case closeSession
  case renameSession(String)
  case closeWindow(String)
  case renameWindow(String, label: String)
  case renameBlock(String, label: String)
  case movePane(String, onto: String, side: RexDropSide)
  case breakOut(String)
  case moveSession(before: String?)
  case moveWindow(String, before: String?)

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
    case .renameBlock: "rename-block"
    case .movePane: "move-pane"
    case .breakOut: "break-out"
    case .moveSession: "move-session"
    case .moveWindow: "move-window"
    }
  }

  public var keyName: String {
    if case .popup(let name) = self { return "popup:\(name)" }

    return name
  }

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
      var before: String?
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
    case .renameBlock(let pane, let label): return Request(action: name, block: pane, label: label)
    case .movePane(let pane, let target, let side):
      return Request(action: name, block: pane, target: target, side: side)
    case .breakOut(let pane): return Request(action: name, block: pane)
    case .moveSession(let before): return Request(action: name, before: before)
    case .moveWindow(let window, let before): return Request(action: name, window: window, before: before)
    }
  }
}

public enum RexDropSide: String, Encodable, Sendable, CaseIterable {
  case left, right, top, bottom

  public init(nearest point: CGPoint, in size: CGSize) {
    let x = size.width > 0 ? point.x / size.width : 0.5
    let y = size.height > 0 ? point.y / size.height : 0.5
    let edges: [(RexDropSide, Double)] = [(.left, x), (.right, 1 - x), (.top, y), (.bottom, 1 - y)]

    self = edges.min { $0.1 < $1.1 }?.0 ?? .right
  }
}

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

  public static func agentActivity(_ client: VisorClient) async throws -> [AgentPaneActivity] {
    try await client.get("/api/rex/activity")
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

    return (try? VisorClient.decoder.decode(Change.self, from: Data(event.data.utf8))).map { ($0.block, $0.status) }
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
      "/api/rex/sessions/\(VisorClient.escape(session))/actions", action.request(block: block))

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

  public static func screen(_ client: VisorClient, session: String, block: String) async throws -> RexScreen {
    try await client.get("/api/rex/blocks/\(VisorClient.escape(session))/\(VisorClient.escape(block))/screen")
  }

  public static func composer(
    _ client: VisorClient, session: String, block: String
  ) async throws
    -> PaneComposer
  {
    try await client.get("/api/rex/blocks/\(VisorClient.escape(session))/\(VisorClient.escape(block))/composer")
  }

  public static func respond(
    _ client: VisorClient, session: String, block: String, promptId: String, action: RexRespondAction
  ) async throws -> RexRespondResult {
    try await client.post(
      "/api/rex/blocks/\(VisorClient.escape(session))/\(VisorClient.escape(block))/respond",
      action.body(promptId: promptId))
  }

  private func path(_ action: String) -> String {
    "/api/rex/blocks/\(VisorClient.escape(session))/\(VisorClient.escape(block))/\(action)"
  }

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
      return (try? VisorClient.decoder.decode(Size.self, from: Data(event.data.utf8))).map {
        .resize(columns: $0.cols, rows: $0.rows)
      }
    case .exit: return .exit
    default: return nil
    }
  }

  public func input(_ text: String) async throws {
    try await client.send(path("input"), ["data": text])
  }

  public func keys(_ steps: [TerminalChatKeyStep], message: TerminalChatSent?) async throws {
    try await client.send(path("keys"), TerminalKeySteps(steps: steps, message: message))
  }

  public func sendNow() async throws {
    try await client.send(path("chat/send-now"))
  }

  /// Asks for the terminal at the phone's size while the phone reads it; the Mac gets it back after.
  public func resize(_ size: TerminalSize) async throws {
    try await client.send(path("fit"), size)
  }
}
