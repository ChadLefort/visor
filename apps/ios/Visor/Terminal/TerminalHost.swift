import Observation
import SwiftUI
import TerminalCore
import VisorKit

/// Where a terminal's program runs.
enum TerminalSource: Hashable {
  /// A login shell Visor runs, by its terminal id: a conversation's key, or `home`.
  case shell(String)
  /// A pane in a Rex session, and the session's other panes, tabs and sessions to move to.
  case rex(session: String, block: String)
  #if DEBUG
    /// Canned output and a local echo, for screenshots of the drawing without a server.
    case sample
  #endif
}

/// A terminal on screen and what goes with it: the session drawing it, the keyboard row, where it
/// runs, its theme, and letting go of it. A Rex terminal moves between panes, each a new session,
/// and keeps the row.
@Observable
final class TerminalHost {
  enum Place {
    /// A Visor shell, or none for the debug build's sample, and what to call it until it names itself.
    case shell(ShellConnection?, name: String)
    case rex(RexWorkspace)
  }

  struct NotConnected: LocalizedError {
    var errorDescription: String? { "Not connected to Visor." }
  }

  let place: Place
  private(set) var session: TerminalSession
  let keyboard = TerminalKeyboard()
  @ObservationIgnored private var theme: VisorTheme

  private init(place: Place, transport: any TerminalTransport, theme: VisorTheme) throws {
    self.place = place
    self.theme = theme
    session = try TerminalSession(transport: transport, theme: theme)
  }

  convenience init(_ source: TerminalSource, client: VisorClient?, theme: VisorTheme) throws {
    #if DEBUG
      if case .sample = source {
        try self.init(place: .shell(nil, name: "Sample"), transport: SampleTransport(), theme: theme)

        return
      }
    #endif

    guard let client else { throw NotConnected() }

    switch source {
    case .shell(let id):
      let shell = ShellConnection(client: client, id: id)

      try self.init(place: .shell(shell, name: id == "home" ? "Home" : "Terminal"), transport: shell, theme: theme)
    case .rex(let session, let block):
      let workspace = RexWorkspace(client: client, session: session, block: block)

      try self.init(
        place: .rex(workspace), transport: RexConnection(client: client, session: session, block: block), theme: theme)
      workspace.host = self
    #if DEBUG
      case .sample: throw NotConnected()
    #endif
    }
  }

  var panelTabs: [TerminalPanelTab] {
    if case .rex = place { return TerminalPanelTab.allCases }

    return [.shell, .agents]
  }

  /// What the screen says once the program is gone.
  var ended: String {
    if case .rex = place { return "The pane closed" }

    return "The shell ended"
  }

  /// Something to say while the terminal is live, like an action that failed.
  var note: String? {
    if case .rex(let workspace) = place { return workspace.note }

    return nil
  }

  /// What "here" is for a new agent, when the terminal has somewhere to start one.
  var agentHere: String? {
    switch place {
    case .shell: session.folder.map { "Here · \(($0 as NSString).lastPathComponent)" }
    case .rex(let workspace):
      workspace.current.map { "Beside \($0.pane.label.isEmpty ? "this pane" : $0.pane.label)" }
    }
  }

  /// How many panes the tab on screen has, for the pane switcher: none outside Rex.
  var paneCount: Int {
    if case .rex(let workspace) = place { return workspace.current?.window.panes.count ?? 0 }

    return 0
  }

  func start() {
    session.start()

    if case .rex(let workspace) = place { Task { await workspace.load() } }
  }

  func stop() {
    session.stop()
    keyboard.release()
  }

  /// Puts another terminal on screen in this one's place, as a Rex pane does moving to another.
  func show(_ transport: any TerminalTransport) throws {
    let next = try TerminalSession(transport: transport, theme: theme)

    stop()
    next.start()
    session = next
  }

  /// Lets go of a mirrored terminal while the app is away, which gives a Rex pane back to the Mac.
  func background() {
    if session.transport.mirrored { session.pause() }
  }

  func apply(_ theme: VisorTheme) {
    self.theme = theme
    session.apply(theme)
  }

  /// The program is gone: a Rex terminal goes to the pane Rex shows now.
  func programEnded() {
    if case .rex(let workspace) = place { workspace.paneEnded() }
  }

  func startAgent(_ agent: AgentCLI, in place: AgentPlace, _ app: AppModel) {
    switch self.place {
    case .shell(let shell, _): TerminalAgents.shared.start(agent, in: place, from: shell?.id, app)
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

  /// A key from the bar or the pad, with the held modifiers added.
  func press(_ key: TerminalKey, _ modifiers: TerminalModifiers = []) {
    session.canvas?.press(key, modifiers: modifiers)
  }

  /// Dictates into the terminal: what's heard is typed once it's done, without pressing Return.
  func dictate() {
    keyboard.dictation.toggle(done: { [weak self] heard in
      guard let session = self?.session, !heard.isEmpty else { return }

      session.send(session.terminal.paste(heard))
    })
  }
}

/// The snippets panel's tabs: the owner's snippets by group, and Rex's actions in a Rex terminal.
enum TerminalPanelTab: String, CaseIterable, Identifiable {
  case shell, agents, rex

  var id: String { rawValue }

  var group: TerminalSnippet.Group? { TerminalSnippet.Group(rawValue: rawValue) }

  var title: String { group?.title ?? "Rex" }
}
