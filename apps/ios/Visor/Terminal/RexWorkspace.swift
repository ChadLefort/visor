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
  let keyboard = TerminalKeyboard()
  /// What went wrong with the last action, shown until the next one.
  var failure: String?
  var switching = false
  /// An action on its way, so its tile shows it's working.
  private(set) var acting: RexAction.Name?
  private let client: VisorClient

  init(client: VisorClient, session: String, block: String) throws {
    self.client = client
    self.session = session
    self.block = block
    terminal = try TerminalSession(
      transport: RexConnection(client: client, session: session, block: block), theme: ThemeStore.shared.theme)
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

  func start() {
    terminal.start()
    Task { await load() }
  }

  func stop() {
    terminal.stop()
    keyboard.release()
  }

  func load() async {
    do {
      rex = try await RexConnection.sessions(client)
    } catch {
      failure = error.localizedDescription
    }
  }

  /// Puts a pane on screen, keeping the bar as it was.
  func show(session: String, block: String) {
    switching = false

    guard block != self.block || session != self.session else { return }

    let next: TerminalSession

    do {
      next = try TerminalSession(
        transport: RexConnection(client: client, session: session, block: block), theme: ThemeStore.shared.theme)
    } catch {
      failure = error.localizedDescription
      return
    }

    terminal.stop()
    keyboard.release()
    next.start()
    self.session = session
    self.block = block
    terminal = next
  }

  /// The pane beside this one in the tab's layout order, wrapping round, for a swipe or the strip.
  func step(_ by: Int) {
    guard let current, current.window.panes.count > 1 else { return }

    let panes = current.window.panes
    let next = panes[(current.index + by + panes.count) % panes.count]

    show(session: current.session.id, block: next.id)
  }

  /// The pane on screen ended, as when it was closed on the Mac: the phone goes to what Rex shows.
  func paneEnded() {
    Task {
      await load()

      if rex?.locate(block) == nil, let focused = rex?.focused(in: session) {
        show(session: session, block: focused)
      }
    }
  }

  // MARK: Acting

  func run(_ action: RexAction) {
    var action = action

    action.block = action.block ?? block
    acting = action.action
    failure = nil

    Task {
      defer { acting = nil }

      do {
        let focus = try await RexConnection.act(client, session: session, action)

        await load()

        if let focus { show(session: focus.session, block: focus.block) }
      } catch {
        failure = error.localizedDescription
      }
    }
  }
}
