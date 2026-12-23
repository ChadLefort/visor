import SwiftUI
import Testing
import VisorKit

@testable import Visor

extension Snapshots {
  fileprivate func terminal() throws -> (AppModel, TerminalHost) {
    let app = try FixtureVisor.idleApp()

    return (app, try TerminalHost(.sample, client: try #require(app.client), rex: app.terminals.rex, theme: .oneDark))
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

    await app.terminals.rex.load(try #require(app.client))

    let window = try #require(app.terminals.rex.sessions?.sessions.first?.windows.first)

    try assertLook(
      RexPanePeekView(peek: RexPanePeek(window: window.id, list: app.terminals.rex, current: "block:a") { _ in })
        .environment(app),
      named: "pane-peek")
  }

  @Test(arguments: [RexPaneMove?.none, .split(onto: "block:e", side: .bottom), .breakOut, .putBack])
  func paneMove(_ move: RexPaneMove?) async throws {
    let app = try FixtureVisor.idleApp()

    await app.terminals.rex.load(try #require(app.client))

    let pane = try #require(app.terminals.rex.sessions?.sessions.first?.windows.first?.panes.last { !$0.floating })
    let mover = RexPaneMover(session: "session:1", block: pane.id, name: "logs", target: nil)

    mover.move = move

    let name =
      switch move {
      case nil: "start"
      case .split: "split"
      case .breakOut: "out"
      case .putBack: "back"
      case .reorder: "tab"
      }

    try assertLook(RexPaneMoveView(mover: mover).environment(app), named: "pane-move-\(name)")
  }

  @Test func linkedRexHosts() throws {
    let app = try FixtureVisor.idleApp()
    let sessions = try JSONDecoder().decode([RexSessions.Session].self, from: cakeSessions)

    try assertLook(
      NavigationStack {
        ScrollView {
          VStack(alignment: .leading, spacing: 0) {
            RexHostHeader(
              name: "Cake", icon: "ubuntu", color: "#e95420", sessions: sessions.count, online: true, folded: false,
              fold: {}, new: MachineNewMenu(name: "Cake", target: nowhere, sessions: sessions))
            OtherRex(name: "Cake", reach: .sessions(sessions), collapsed: [], toggle: { _ in }, target: nowhere)
            RexHostHeader(
              name: "Mac M1", icon: "laptop", color: "#c586c0", sessions: 0, online: false, folded: false, fold: {})
            OtherRex(
              name: "Mac M1", reach: .offline("Mac M1 didn't answer."), collapsed: [], toggle: { _ in }, target: nowhere
            )
          }
          .padding(.horizontal, 16)
        }
        .screenBackground()
      }
      .environment(app),
      named: "linked-rex-hosts")
  }

  @Test func chatApproval() throws {
    let chat = try JSONDecoder().decode(TerminalChatSnapshot.self, from: blockedChat)

    try assertLook(
      VStack(alignment: .trailing, spacing: 16) {
        TerminalAgentSwitcher(snapshot: chat) { _ in }
          .padding(.trailing, 12)
        TerminalChatBlockedBar(
          approval: chat.approval, tool: chat.tools.last, answer: { _ in true }, onOpenTerminal: {})
      }
      .padding(.vertical, 16),
      named: "chat-approval", screen: false)
  }

  @Test func chatProblem() throws {
    try assertLook(
      TerminalChatProblem(
        text: "What you typed didn't arrive: The agent is asking something in its terminal. Answer that first."
      ) {}
      .padding(.vertical, 16),
      named: "chat-problem", screen: false)
  }

  @Test func terminalComposer() throws {
    let (app, host) = try terminal()
    defer { host.stop() }

    try assertLook(
      FocusedComposer(host: host).environment(app), named: "terminal-composer", screen: false)
  }
}

private let nowhere = RexTarget(
  member: LinkMember(url: "https://cake.example.com", name: "Cake", color: "#e95420", icon: "ubuntu")
) {}

private let blockedChat = Data(
  #"""
  {"harness":"claude","mark":"claude-code","name":"Claude Code","interrupt":"escape","status":"blocked","messages":[],
   "tools":[],"hasEarlier":false,"candidates":[],"state":"ready","revision":1,
   "approval":{"title":"Bash command needs approval","detail":"rm -rf dist && bun run build\nRebuild from scratch"},
   "workflows":[{"id":"wf_1","name":"review-changes","state":"running","progress":"Running · 0 of 1 finished",
    "agents":[{"id":"a1","name":"Check tests","state":"running"}]}]}
  """#.utf8)

// oxlint-disable-next-line visor/comments
// Leaves out a working pane, whose spinner animates and differs between runs.
private let cakeSessions = Data(
  #"""
  [{"id":"session:cake","label":"deploys","active":"window:1","windows":[
   {"id":"window:1","label":"","focused":"block:1",
    "layout":{"split":{"direction":"horizontal","ratio":0.5,"before":{"pane":"block:1"},"after":{"pane":"block:2"}}},
    "panes":[
    {"id":"block:1","paneKey":"rex:1","label":"Claude Code","program":"claude","status":"blocked",
     "rect":[0,0,0.5,1],"floating":false},
    {"id":"block:2","paneKey":"rex:2","label":"logs","program":"tail","status":"done",
     "rect":[0.5,0,0.5,1],"floating":false}]},
   {"id":"window:2","label":"","focused":"block:3","layout":{"pane":"block:3"},"panes":[
    {"id":"block:3","paneKey":"rex:3","label":"shell","program":null,"status":"idle",
     "rect":[0,0,1,1],"floating":false}]}]}]
  """#.utf8)

/// The terminal screen owns the composer's focus, so this stands in for it.
private struct FocusedComposer: View {
  let host: TerminalHost
  @FocusState private var focused: Bool

  var body: some View { TerminalComposer(host: host, harness: nil, focused: $focused) }
}
