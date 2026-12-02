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
      RexPanePeekView(peek: RexPanePeek(window: window.id, current: "block:a", holding: true) { _ in })
        .environment(app),
      named: "pane-peek")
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
