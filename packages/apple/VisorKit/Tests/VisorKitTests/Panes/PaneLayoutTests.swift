import CoreGraphics
import Foundation
import Testing

@testable import VisorKit

struct PaneLayoutTests {
  private let chat = PaneID("chat")
  private let todos = PaneID("todos")
  private let pull = PaneID("pull")
  private let board = CGRect(x: 0, y: 0, width: 1348, height: 816)

  private var mainBoard: PaneWorkspace {
    let side = PaneNode.split(
      axis: .column, children: [.leaf(todos), .leaf(pull)], shares: [360.0 / 808, 448.0 / 808])
    let root = PaneNode.split(axis: .row, children: [.leaf(chat), side], shares: [760.0 / 1340, 580.0 / 1340])

    return PaneWorkspace(name: "Morning", root: root, focused: chat) ?? PaneWorkspace(name: "Morning", pane: chat)
  }

  @Test func aRefusedPaneSaysWhetherRoomOrTheCountStoppedIt() {
    let limits = PaneLimits.shared

    #expect(limits.refusal(to: "dock", beside: limits.panes - 1).hasPrefix("No room to dock"))
    #expect(limits.refusal(to: "dock", beside: limits.panes) == "\(limits.panes) panes is the most.")
  }

  @Test func panesAreNumberedInReadingOrder() {
    #expect(mainBoard.panes == [chat, todos, pull])
  }

  @Test func aSplitGivesTheNewPaneTheShareItIsAskedFor() throws {
    let new = PaneID("new")
    let alone = PaneWorkspace(pane: chat)
    let below = try #require(alone.splitting(chat, .down, share: 0.35, new: new, in: board))
    let above = try #require(alone.splitting(chat, .up, share: 0.35, new: new, in: board))
    let nested = try #require(
      mainBoard.splitting(todos, .down, share: 0.35, new: new, in: board.insetBy(dx: 0, dy: -600)))

    #expect(below.root == .split(axis: .column, children: [.leaf(chat), .leaf(new)], shares: [0.65, 0.35]))
    #expect(above.root == .split(axis: .column, children: [.leaf(new), .leaf(chat)], shares: [0.35, 0.65]))

    guard case .split(.row, let columns, _) = nested.root, case .split(.column, _, let shares) = columns[1] else {
      Issue.record("the side column is gone")

      return
    }

    #expect(abs(shares[0] - 360.0 / 808 * 0.65) < 0.000_01 && abs(shares[1] - 360.0 / 808 * 0.35) < 0.000_01)
  }

  @Test(arguments: 0..<20) func equalNeighboursNeverFocusedAreReachedFromTheTop(_ run: Int) {
    let (from, top, bottom) = (PaneID("from \(run)"), PaneID("top \(run)"), PaneID("bottom \(run)"))
    let stack = PaneNode.split(axis: .column, children: [.leaf(top), .leaf(bottom)], shares: [0.5, 0.5])
    let row = PaneNode.split(axis: .row, children: [.leaf(from), stack], shares: [0.5, 0.5])
    let frames = PaneFrames.solve(row, in: board, gap: 8, least: .zero)

    #expect(frames.neighbor(of: from, .right, recent: []) == top)
    #expect(frames.neighbor(of: from, .right, recent: [bottom]) == bottom)
  }

  @Test func aLayoutIsWrittenAsText() throws {
    let text = try #require(
      PaneLayoutText("row(/chat/TEST-428*@0.57, column(/todos@0.44,/github/acme/test-chambers/pull/137))"))

    guard case .split(.row, let columns, let shares) = text.root, case .leaf(let first) = columns[0],
      case .split(.column, let rows, let rowShares) = columns[1]
    else {
      Issue.record("not the Main board's tree")

      return
    }

    #expect(shares == [0.57, 0.43] && rowShares == [0.44, 0.56])
    #expect(text.focused == first && text.leaves[first] == "/chat/TEST-428")
    #expect(
      rows.compactMap { node in if case .leaf(let pane) = node { text.leaves[pane] } else { nil } } == [
        "/todos", "/github/acme/test-chambers/pull/137",
      ])
    #expect(PaneLayoutText("row(/todos") == nil)
    #expect(PaneLayoutText("row(/todos,)") == nil)
    #expect(PaneLayoutText("terminal")?.root.leaves.count == 1)
  }

  @Test func eachTabHasALayoutOfItsOwn() {
    let tabs = PaneLayoutText.tabs("jira;;row(/chat/TEST-428,browser)")

    #expect(tabs.map { $0?.leaves.count } == [1, nil, 2])
  }

  @Test func aStoredLayoutThatBreaksARuleIsNotSound() throws {
    let workspace = mainBoard
    let layout = PaneLayout(workspaces: [workspace], shown: workspace.id, contents: [:])
    let stored = try JSONDecoder().decode(PaneLayout.self, from: JSONEncoder().encode(layout))

    #expect(stored == layout && stored.sound)
    #expect(!PaneLayout(workspaces: [workspace, workspace], shown: workspace.id, contents: [:]).sound)
    #expect(!PaneLayout(workspaces: [workspace], shown: "gone", contents: [:]).sound)
    #expect(
      PaneWorkspace(
        name: "Twice", root: .split(axis: .row, children: [.leaf(chat), .leaf(chat)], shares: [0.5, 0.5]), focused: nil)
        == nil)
  }

  @Test func aPaneGivesItsRoomFocusAndMaximizeToTheOneThatReplacesIt() {
    let new = PaneID("new")
    var alone = PaneWorkspace(name: "1", pane: chat)
    var workspace = mainBoard

    alone.replace(chat, with: new)
    workspace.toggleMaximized(pull)
    workspace.replace(pull, with: new)

    #expect(alone.panes == [new] && alone.focused == new && alone.focusOrder == [new])
    #expect(workspace.panes == [chat, todos, new] && workspace.focused == new && workspace.maximized == new)
    #expect(workspace.frames(in: board).panes[new] == mainBoard.frames(in: board).panes[pull])

    workspace.replace(chat, with: todos)

    #expect(workspace.panes == [chat, todos, new])
  }

  @Test func aFloatingPaneIsStoredWithItsFrameAndIsInOnePlaceOnly() throws {
    let workspace = mainBoard
    let frame = CGRect(x: 120, y: 80, width: 720, height: 520)
    let floated = FloatingPane(pane: PaneID("float"), frame: frame)
    let layout = PaneLayout(workspaces: [workspace], shown: workspace.id, floating: [floated], contents: [:])
    let stored = try JSONDecoder().decode(PaneLayout.self, from: JSONEncoder().encode(layout))
    let tooMany = (0...PaneLimits.shared.floating).map { FloatingPane(pane: PaneID("float\($0)"), frame: frame) }

    #expect(stored == layout && stored.sound)
    #expect(
      !PaneLayout(
        workspaces: [workspace], shown: workspace.id, floating: [FloatingPane(pane: chat, frame: frame)], contents: [:]
      ).sound)
    #expect(!PaneLayout(workspaces: [workspace], shown: workspace.id, floating: tooMany, contents: [:]).sound)
  }

  @Test func aLayoutLeavesOutPanesThatCantComeBack() throws {
    let tools = PaneID("tools")
    let room = CGRect(x: 0, y: 0, width: 2400, height: 1300)
    let split = try #require(mainBoard.splitting(chat, .right, new: tools, in: room))
    let alone = PaneWorkspace(pane: tools)
    let floated = FloatingPane(pane: tools, frame: board)
    let layout = PaneLayout(
      workspaces: [split], shown: split.id, contents: [chat.raw: .newChat, tools.raw: .empty])
    let kept = try #require(layout.without([tools]))

    #expect(kept.sound && kept.workspaces[0].panes == [chat, todos, pull] && kept.workspaces[0].focused == chat)
    #expect(kept.contents == [chat.raw: .newChat])
    #expect(layout.without([]) == layout)

    let moved = PaneLayout(workspaces: [alone, mainBoard], shown: alone.id, contents: [:]).without([tools])

    #expect(moved?.workspaces.count == 1 && moved?.shown == moved?.workspaces.first?.id)
    #expect(
      PaneLayout(workspaces: [mainBoard], shown: mainBoard.id, floating: [floated], contents: [:])
        .without([tools])?.floating.isEmpty == true)
    #expect(PaneLayout(workspaces: [alone], shown: alone.id, contents: [:]).without([tools]) == nil)
  }

  @Test func aStoredLayoutLeavesOutPanesOfAKindThatIsGone() throws {
    let gone = PaneID("desktop")
    let room = CGRect(x: 0, y: 0, width: 2400, height: 1300)
    let split = try #require(mainBoard.splitting(chat, .right, new: gone, in: room))
    let alone = PaneWorkspace(pane: gone)

    func reopened(_ workspace: PaneWorkspace) throws -> PaneLayout {
      let layout = PaneLayout(
        workspaces: [workspace], shown: workspace.id, contents: [chat.raw: .newChat, gone.raw: .empty])
      let saved = try #require(String(data: JSONEncoder().encode(layout), encoding: .utf8))
      let older = saved.replacing(#"{"empty":{}}"#, with: #"{"vmDesktop":{"folder":"/work","name":"work-vm"}}"#)

      #expect(older != saved)

      return try JSONDecoder().decode(PaneLayout.self, from: Data(older.utf8))
    }

    let kept = try reopened(split)
    let empty = try reopened(alone)

    #expect(kept.sound && kept.workspaces[0].panes == [chat, todos, pull] && kept.contents == [chat.raw: .newChat])
    #expect(empty.sound && empty.workspaces[0].panes == [gone] && empty.contents[gone.raw] == nil)
  }

  private let pullPage = PaneContent.page(place: "github", paths: ["/github/acme/test-chambers/pull/137"])
  private let shell = PaneContent.terminal(shell: "pane-00000000000000aa")

  private func tabs(_ contents: [PaneContent], shown: Int) -> PaneLayout {
    let tabs = contents.indices.map { PaneWorkspace(id: "tab\($0)", pane: PaneID("saved\($0)")) }

    return PaneLayout(
      workspaces: tabs, shown: tabs[shown].id,
      contents: Dictionary(uniqueKeysWithValues: contents.enumerated().map { ("saved\($0)", $1) }))
  }

  @Test func aPageOpenedFromElsewhereGoesToTheTabThatShowsIt() {
    let saved = tabs([pullPage, shell], shown: 1)
    let opened = saved.opening(pullPage, in: PaneID("asked"))

    #expect(opened.shown == "tab0" && opened.workspaces == saved.workspaces && opened.contents == saved.contents)

    let split = PaneLayout(
      workspaces: [mainBoard, PaneWorkspace(id: "other", pane: PaneID("shell"))], shown: "other",
      contents: [pull.raw: pullPage, "shell": shell])
    let found = split.opening(.page(place: "work", paths: ["/work", "/github/acme/test-chambers/pull/137"]), in: chat)

    #expect(found.shown == split.workspaces[0].id && found.workspaces[0].focused == pull && found.sound)
  }

  @Test func aPageOpenedFromElsewhereGetsATabOfItsOwnBesideATerminal() {
    let asked = PaneID("asked")
    let saved = tabs([.page(place: "todos", paths: []), shell], shown: 1)
    let opened = saved.opening(pullPage, in: asked)

    #expect(opened.sound && opened.workspaces.count == 3)
    #expect(opened.workspaces.last?.panes == [asked] && opened.shown == opened.workspaces.last?.id)
    #expect(opened.contents["saved1"] == shell && opened.contents["asked"] == pullPage)
  }

  @Test func aPageOpenedFromElsewhereNeverTakesATerminalsPlace() {
    let asked = PaneID("asked")
    let home = PaneContent.page(place: "home", paths: [])
    let terminals = Array(repeating: shell, count: PaneLimits.shared.workspaces)
    let full = tabs(terminals, shown: 2)
    let crowded = tabs(terminals.dropLast() + [home], shown: 2).opening(pullPage, in: asked)
    let alone = tabs([home], shown: 0).opening(pullPage, in: asked)

    #expect(full.opening(pullPage, in: asked) == full)
    #expect(crowded.sound && crowded.shown == crowded.workspaces.last?.id)
    #expect(crowded.workspaces.last?.panes == [asked] && crowded.contents["saved2"] == shell)
    #expect(alone.workspaces.map(\.panes) == [[asked]])
  }

  @Test func aTerminalPaneStoredBeforeItKeptItsFolderStillReads() throws {
    let before = Data(#"{"terminal":{"shell":"pane-00000000000000aa"}}"#.utf8)
    let kept = PaneContent.terminal(shell: "pane-00000000000000aa", folder: "/work", fontSize: 14)

    #expect(try JSONDecoder().decode(PaneContent.self, from: before) == .terminal(shell: "pane-00000000000000aa"))
    #expect(try JSONDecoder().decode(PaneContent.self, from: JSONEncoder().encode(kept)) == kept)
  }

  @Test func aBrowserPaneStoredBeforeItKeptItsKindOfChatStillReads() throws {
    let saved = Data(#"{"browser":{"conversation":"TEST-428","urls":["https://example.com/"],"active":0}}"#.utf8)
    let general = PaneContent.browser(conversation: "chat", isGeneral: true, urls: ["https://example.com/"])

    #expect(
      try JSONDecoder().decode(PaneContent.self, from: saved)
        == .browser(conversation: "TEST-428", isGeneral: nil, urls: ["https://example.com/"]))
    #expect(try JSONDecoder().decode(PaneContent.self, from: JSONEncoder().encode(general)) == general)
  }

  @Test func frameInterpolationMatchesEndpointsAndMidpoint() {
    let start = CGRect(x: 10, y: 20, width: 100, height: 200)
    let end = CGRect(x: 50, y: 100, width: 300, height: 400)

    #expect(PaneFrames.lerp(start, to: end, by: 0) == start)
    #expect(PaneFrames.lerp(start, to: end, by: 1) == end)
    #expect(PaneFrames.lerp(start, to: end, by: 0.5) == CGRect(x: 30, y: 60, width: 200, height: 300))
  }

  @Test func savedTabsNamedByNumberFollowTheirPanesAndOwnNamesStay() throws {
    let named = try JSONEncoder().encode(PaneWorkspace(name: "Morning", pane: chat))
    let text = try #require(String(data: named, encoding: .utf8)).replacingOccurrences(of: "Morning", with: "3")
    let numbered = try JSONDecoder().decode(PaneWorkspace.self, from: Data(text.utf8))

    #expect(numbered.name.isEmpty && numbered.sound)
    #expect(try JSONDecoder().decode(PaneWorkspace.self, from: named).name == "Morning")
    #expect(PaneWorkspace(name: " 12 ", pane: chat).name.isEmpty)
  }
}
