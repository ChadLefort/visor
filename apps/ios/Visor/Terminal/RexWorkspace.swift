import Observation
import SwiftUI
import VisorKit

/// A Rex session on the phone as it is on the Mac: its tabs and panes, the one pane on screen, and
/// the owner's keys acting on it through Visor. Switching panes starts that pane's stream; an action
/// that moves Rex's focus, like a split or a new tab, takes the phone along.
@Observable
final class RexWorkspace {
  private(set) var rex: RexSessions?
  private(set) var session: String
  private(set) var block: String
  /// The pane on screen.
  private(set) var terminal: TerminalSession
  /// What went wrong with the last action, shown until the next one.
  var failure: String?
  var switching = false
  /// An action on its way, so its tile shows it's working.
  private(set) var acting: RexAction.Name?

  init(session: String, block: String) throws {
    self.session = session
    self.block = block
    terminal = try TerminalSession(source: .rex(session: session, block: block))
  }

  // MARK: Where the phone is

  var current: (session: RexSessions.Session, window: RexSessions.Window, index: Int)? { rex?.locate(block) }

  /// The tab on screen, and its number from 1, as Rex numbers them.
  var tabNumber: Int? {
    guard let current else { return nil }

    return current.session.windows.firstIndex { $0.id == current.window.id }.map { $0 + 1 }
  }

  var title: String {
    guard let current else { return "Rex" }

    let pane = current.window.panes[current.index]

    return [current.session.name, tabNumber.map { "tab \($0)" }, pane.label.isEmpty ? nil : pane.label]
      .compactMap { $0 }.joined(separator: " · ")
  }

  /// The owner's key for an action, written short, like `^b,%`.
  func keys(_ action: RexAction) -> String? {
    rex?.keys[action.keyName].map(RexKeys.display)
  }

  // MARK: Moving

  func start(_ app: AppModel) {
    terminal.apply(ThemeStore.shared.theme)
    terminal.start(app)
    Task { await load(app) }
  }

  func stop() { terminal.stop() }

  func load(_ app: AppModel) async {
    guard let client = app.client else { return }

    do {
      rex = try await RexConnection.sessions(client)
    } catch {
      failure = error.localizedDescription
    }
  }

  /// Puts a pane on screen, keeping the bar as it was.
  func show(session: String, block: String, _ app: AppModel) {
    switching = false

    guard block != self.block || session != self.session,
      let next = try? TerminalSession(source: .rex(session: session, block: block))
    else { return }

    let panelOpen = terminal.panelOpen

    terminal.stop()
    next.panelOpen = panelOpen
    next.apply(ThemeStore.shared.theme)
    next.start(app)
    self.session = session
    self.block = block
    terminal = next
  }

  /// The pane beside this one in the tab's layout order, wrapping round, for a swipe or the strip.
  func step(_ by: Int, _ app: AppModel) {
    guard let current, current.window.panes.count > 1 else { return }

    let panes = current.window.panes
    let next = panes[(current.index + by + panes.count) % panes.count]

    show(session: current.session.id, block: next.id, app)
  }

  /// The pane on screen ended, as when it was closed on the Mac: the phone goes to what Rex shows.
  func paneEnded(_ app: AppModel) {
    Task {
      await load(app)

      if rex?.locate(block) == nil, let focused = rex?.focused(in: session) {
        show(session: session, block: focused, app)
      }
    }
  }

  // MARK: Acting

  func run(_ action: RexAction, _ app: AppModel) {
    guard let client = app.client else { return }

    var action = action

    action.block = action.block ?? block
    acting = action.action
    failure = nil

    Task {
      defer { acting = nil }

      do {
        let focus = try await RexConnection.act(client, session: session, action)

        await load(app)

        if let focus { show(session: focus.session, block: focus.block, app) }
      } catch {
        failure = error.localizedDescription
      }
    }
  }
}
