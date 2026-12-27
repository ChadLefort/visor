import Foundation
import Testing
import VisorKit

@testable import Visor

@MainActor
struct PaneReturnTests {
  @Test func aRexTerminalComesBackOnTheTabPickedInIt() throws {
    let server = Server(origin: try #require(URL(string: "http://fixture.invalid")))
    let client = VisorClient(server: server, cookie: nil, configuration: .ephemeral)
    let host = try TerminalHost(
      .rex(session: "main", block: "b1", on: nil), client: client, rex: RexList(), theme: ThemeStore.shared.theme)
    defer { host.stop() }

    #expect(host.route == .rexTerminal(session: "main", block: "b1"))

    guard case .rex(let workspace) = host.place else { return }

    workspace.show(session: "notes", block: "b7")
    #expect(host.route == .rexTerminal(session: "notes", block: "b7"))
  }
}
