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

  @Test func linkedRexHosts() throws {
    let app = try FixtureVisor.idleApp()
    let client = try #require(app.client)
    let sessions = try JSONDecoder().decode([RexSessions.Session].self, from: cakeSessions)
    let cake = LinkMember(url: "https://cake.example.com", name: "Cake", color: "#e95420", icon: "ubuntu")
    let atlas = LinkMember(url: "https://atlas.example.com", name: "Atlas", color: "#569cd6", icon: "server")
    let hosts = [
      LinkedRex(member: cake, state: .rex(RexMachine(member: cake, name: "Cake", client: client, sessions: sessions))),
      LinkedRex(member: atlas, state: .offline("Atlas didn't answer.")),
    ]

    try assertLook(
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          ForEach(hosts) { host in
            RexHostHeader(
              member: host.member, sessions: host.sessions.count, online: host.online, folded: false, fold: {})
            LinkedRexHost(host: host, collapsed: [], toggle: { _ in })
          }
        }
        .padding(.horizontal, 16)
      }
      .screenBackground()
      .environment(app),
      named: "linked-rex-hosts")
  }

  @Test func terminalComposer() throws {
    let (app, host) = try terminal()
    defer { host.stop() }

    try assertLook(
      FocusedComposer(host: host).environment(app), named: "terminal-composer", screen: false)
  }
}

// oxlint-disable-next-line visor/comments
// Leaves out a working pane, whose spinner animates and differs between runs.
private let cakeSessions = Data(
  #"""
  [{"id":"session:cake","label":"deploys","active":"window:1","windows":[
   {"id":"window:1","label":"","focused":"block:1","panes":[
    {"id":"block:1","paneKey":"rex:1","label":"Claude Code","program":"claude","status":"blocked",
     "rect":[0,0,0.5,1],"floating":false},
    {"id":"block:2","paneKey":"rex:2","label":"logs","program":"tail","status":"done",
     "rect":[0.5,0,0.5,1],"floating":false}]},
   {"id":"window:2","label":"","focused":"block:3","panes":[
    {"id":"block:3","paneKey":"rex:3","label":"shell","program":null,"status":"idle",
     "rect":[0,0,1,1],"floating":false}]}]}]
  """#.utf8)

/// The terminal screen owns the composer's focus, so this stands in for it.
private struct FocusedComposer: View {
  let host: TerminalHost
  @FocusState private var focused: Bool

  var body: some View { TerminalComposer(host: host, harness: nil, focused: $focused) }
}
