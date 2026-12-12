import Observation
import SwiftUI
import TerminalCore
import VisorKit

enum TerminalSource: Hashable {
  case shell(String, on: LinkMember?)
  case rex(session: String, block: String, on: LinkMember?)
  #if DEBUG
    case sample
  #endif

  var member: LinkMember? {
    switch self {
    case .shell(_, let member), .rex(_, _, let member): return member
    #if DEBUG
      case .sample: return nil
    #endif
    }
  }

  var logLabel: String {
    switch self {
    case .shell(let id, _): "shell(\(id))"
    case .rex(let session, let block, _): "rex(\(session)/\(block))"
    #if DEBUG
      case .sample: "sample"
    #endif
    }
  }
}

@Observable
final class TerminalHost {
  enum Place {
    case shell(ShellConnection?, name: String)
    case rex(RexWorkspace)
  }

  let place: Place
  let client: VisorClient
  let member: LinkMember?
  private(set) var session: TerminalSession
  let keyboard = TerminalKeyboard()
  @ObservationIgnored private var theme: VisorTheme

  private init(
    place: Place, client: VisorClient, member: LinkMember?, transport: any TerminalTransport, theme: VisorTheme
  ) throws {
    self.place = place
    self.client = client
    self.member = member
    self.theme = theme
    session = try TerminalSession(transport: transport, theme: theme)
  }

  convenience init(_ source: TerminalSource, client: VisorClient, rex: RexList, theme: VisorTheme) throws {
    switch source {
    case .shell(let id, let member):
      let shell = ShellConnection(client: client, id: id)

      try self.init(
        place: .shell(shell, name: id == "home" ? "Home" : "Terminal"), client: client, member: member,
        transport: shell, theme: theme)
    case .rex(let session, let block, let member):
      let workspace = RexWorkspace(client: client, list: rex, session: session, block: block)

      try self.init(
        place: .rex(workspace), client: client, member: member,
        transport: RexConnection(client: client, session: session, block: block), theme: theme)
      workspace.host = self
    #if DEBUG
      case .sample:
        try self.init(
          place: .shell(nil, name: "Sample"), client: client, member: nil, transport: SampleTransport(), theme: theme)
    #endif
    }
  }

  var panelTabs: [TerminalPanelTab] {
    if case .rex = place { return TerminalPanelTab.allCases }

    return [.shell, .agents]
  }

  var ended: String {
    if case .rex = place { return "The pane closed" }

    return "The shell ended"
  }

  var note: String? {
    if case .rex(let workspace) = place { return workspace.note }

    return nil
  }

  var agentHere: String? {
    switch place {
    case .shell: session.directory.map { "Here · \(($0 as NSString).lastPathComponent)" }
    case .rex(let workspace):
      workspace.current.map { "Beside \($0.pane.label.isEmpty ? "this pane" : $0.pane.label)" }
    }
  }

  func start() {
    session.start()

    if case .rex(let workspace) = place { Task { await workspace.load() } }
  }

  func stop() {
    session.stop()
    keyboard.release()
  }

  func show(_ transport: any TerminalTransport) throws {
    let next = try TerminalSession(transport: transport, theme: theme)

    stop()
    next.start()
    session = next
  }

  func background() {
    if session.transport.mirrored { session.pause() }
  }

  func apply(_ theme: VisorTheme) {
    self.theme = theme
    session.apply(theme)
  }

  func programEnded() {
    keyboard.dictation.cancel()
    hideKeyboard()

    if case .rex(let workspace) = place { workspace.paneEnded() }
  }

  func agentProjects(_ app: AppModel) -> [Project] { member == nil ? app.dashboard?.projects ?? [] : [] }

  func startAgent(_ agent: AgentCLI, in place: AgentPlace, _ app: AppModel) {
    switch self.place {
    case .shell(let shell, _): TerminalAgents.shared.start(agent, in: place, from: shell?.id, on: member, app)
    case .rex(let workspace): workspace.run(.newAgent(agent: agent.id, place: place))
    }
  }

  func end(_ shell: ShellConnection) {
    Task {
      do {
        try await shell.close()
      } catch {
        session.problem = "The shell didn't end: \(error.localizedDescription)"
      }
    }
  }

  func showKeyboard() { _ = session.canvas?.becomeFirstResponder() }

  func hideKeyboard() { _ = session.canvas?.resignFirstResponder() }

  func press(_ key: TerminalKey, _ modifiers: TerminalModifiers = []) {
    session.canvas?.press(key, modifiers: modifiers)
  }

  func newline() { session.canvas?.newline() }

  func dictate() {
    keyboard.dictation.start { [weak self] heard in
      guard let session = self?.session, !heard.isEmpty else { return }

      session.send(session.terminal.paste(heard))
    }
  }
}

enum TerminalPanelTab: String, CaseIterable, Identifiable {
  case shell, agents, rex

  var id: String { rawValue }

  var group: TerminalSnippet.Group? { TerminalSnippet.Group(rawValue: rawValue) }

  var title: String { group?.title ?? "Rex" }
}
