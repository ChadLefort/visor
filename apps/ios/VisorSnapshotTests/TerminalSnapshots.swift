import SwiftUI
import Testing
import VisorKit

@testable import Visor

extension Snapshots {
  fileprivate func terminal() throws -> (AppModel, TerminalHost) {
    let app = try FixtureVisor.idleApp()

    return (app, try TerminalHost(.sample, client: nil, rex: app.rex, theme: .oneDark))
  }

  @Test func keyBar() throws {
    let (app, host) = try terminal()
    defer { host.stop() }

    try assertLook(
      TerminalBar(host: host, showsPad: .constant(false)).environment(app),
      named: "key-bar", screen: false)
  }

  @Test func panePeek() async throws {
    let app = try FixtureVisor.idleApp()

    await app.rex.load(try #require(app.client))

    let window = try #require(app.rex.sessions?.sessions.first?.windows.first)

    try assertLook(
      RexPanePeekView(peek: RexPanePeek(window: window.id, current: "block:a") { _ in })
        .environment(app),
      named: "pane-peek")
  }

  @Test(arguments: [RexPaneMove?.none, .split(onto: "block:e", side: .bottom), .breakOut, .putBack])
  func paneMove(_ move: RexPaneMove?) async throws {
    let app = try FixtureVisor.idleApp()

    await app.rex.load(try #require(app.client))

    let pane = try #require(app.rex.sessions?.sessions.first?.windows.first?.panes.last { !$0.floating })
    let mover = RexPaneMover(session: "session:1", block: pane.id, name: "logs")

    mover.move = move

    let name =
      switch move {
      case nil: "start"
      case .split: "split"
      case .breakOut: "out"
      case .putBack: "back"
      }

    try assertLook(RexPaneMoveView(mover: mover).environment(app), named: "pane-move-\(name)")
  }

  @Test func terminalComposer() throws {
    let (app, host) = try terminal()
    defer { host.stop() }

    try assertLook(
      FocusedComposer(host: host).environment(app), named: "terminal-composer", screen: false)
  }
}

/// The terminal screen owns the composer's focus, so this stands in for it.
private struct FocusedComposer: View {
  let host: TerminalHost
  @FocusState private var focused: Bool

  var body: some View { TerminalComposer(host: host, harness: nil, focused: $focused) }
}
