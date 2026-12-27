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

  @Test func theMainBoardsSharesGiveItsFrames() {
    let frames = mainBoard.frames(in: board)

    #expect(frames.panes[chat] == CGRect(x: 0, y: 0, width: 760, height: 816))
    #expect(frames.panes[todos] == CGRect(x: 768, y: 0, width: 580, height: 360))
    #expect(frames.panes[pull] == CGRect(x: 768, y: 368, width: 580, height: 448))
    #expect(
      frames.dividers.map(\.frame) == [
        CGRect(x: 760, y: 0, width: 8, height: 816), CGRect(x: 768, y: 360, width: 580, height: 8),
      ])
  }

  @Test func aRefusedPaneSaysWhetherRoomOrTheCountStoppedIt() {
    let limits = PaneLimits.shared

    #expect(limits.refusal(to: "dock", beside: limits.panes - 1).hasPrefix("No room to dock"))
    #expect(limits.refusal(to: "dock", beside: limits.panes) == "\(limits.panes) panes is the most.")
  }

  @Test func panesAreNumberedInReadingOrder() {
    #expect(mainBoard.panes == [chat, todos, pull])
  }

  @Test func aSplitAlongItsParentsAxisTakesHalfOfItsTargetsShare() throws {
    let new = PaneID("new")
    let split = try #require(mainBoard.splitting(todos, .down, new: new, in: board.insetBy(dx: 0, dy: -300)))

    guard case .split(.row, let columns, _) = split.root, case .split(.column, let rows, let shares) = columns[1] else {
      Issue.record("the side column is gone")

      return
    }

    #expect(rows == [.leaf(todos), .leaf(new), .leaf(pull)])
    #expect(abs(shares[0] - 180.0 / 808) < 0.000_01 && abs(shares[1] - 180.0 / 808) < 0.000_01)
    #expect(split.focused == new)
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

  @Test func aSplitAcrossItsParentsAxisNestsAPair() throws {
    let new = PaneID("new")
    let split = try #require(
      mainBoard.splitting(chat, .right, new: new, in: CGRect(x: 0, y: 0, width: 2400, height: 1300)))

    #expect(split.panes == [chat, new, todos, pull])

    guard case .split(.row, let columns, _) = split.root else {
      Issue.record("the row is gone")

      return
    }

    #expect(columns.count == 3)
  }

  @Test func aSplitThatWouldLeaveAPaneTooSmallIsRefused() {
    #expect(mainBoard.splitting(todos, .right, new: PaneID("new"), in: board) == nil)
    #expect(mainBoard.splitting(todos, .down, new: PaneID("new"), in: board.insetBy(dx: 0, dy: 60)) == nil)
  }

  @Test func closingAPaneGivesItsRoomBackAndFocusesTheLastPaneUsed() {
    var workspace = mainBoard

    workspace.focus(pull)
    workspace.focus(todos)

    let closedTodos = workspace.close(todos)

    #expect(closedTodos && workspace.focused == pull)
    #expect(workspace.frames(in: board).panes[pull] == CGRect(x: 768, y: 0, width: 580, height: 816))

    let closedPull = workspace.close(pull)
    let closedLast = workspace.close(chat)

    #expect(closedPull && !closedLast && workspace.root == .leaf(chat))
  }

  @Test func sameAxisSplitsFlattenAndBadSharesEvenOut() {
    let inner = PaneNode.split(axis: .row, children: [.leaf(todos), .leaf(pull)], shares: [0.5, 0.5])
    let root = PaneNode.split(axis: .row, children: [.leaf(chat), inner], shares: [0.5, 0.5]).normalized()

    #expect(root == .split(axis: .row, children: [.leaf(chat), .leaf(todos), .leaf(pull)], shares: [0.5, 0.25, 0.25]))
    #expect(
      PaneNode.split(axis: .column, children: [.leaf(chat), .leaf(todos)], shares: [0, -1]).normalized()
        == .split(axis: .column, children: [.leaf(chat), .leaf(todos)], shares: [0.5, 0.5]))
    #expect(PaneNode.split(axis: .row, children: [.leaf(chat)], shares: [1]).normalized() == .leaf(chat))
  }

  @Test func aDividerMovesOnlyItsTwoSidesAndStopsAtAPanesMinimum() throws {
    var workspace = mainBoard
    let divider = try #require(workspace.frames(in: board).dividers.first { $0.axis == .row })

    #expect(divider.share(at: 674, gap: 8) == 0.5)
    #expect(divider.share(at: 100, gap: 8) == 320.0 / 1340)
    #expect(divider.share(at: 1300, gap: 8) == 1 - 320.0 / 1340)

    workspace.resize(divider, to: 0.5)

    #expect(workspace.frames(in: board).panes[chat]?.width == 670)
    #expect(workspace.frames(in: board).panes[todos]?.height == 360)
  }

  @Test func aDraggedDividerSnapsToHalfAndToADividerBesideIt() throws {
    let dividers = mainBoard.frames(in: board).dividers
    let column = try #require(dividers.first { $0.axis == .row })

    #expect(PaneSnap.settle(670, for: column, among: dividers, gap: 8).position == 674)
    #expect(PaneSnap.settle(690, for: column, among: dividers, gap: 8).snapped == false)

    let grid = PaneNode.split(
      axis: .row,
      children: [
        .split(axis: .column, children: [.leaf(chat), .leaf(todos)], shares: [0.4, 0.6]),
        .split(axis: .column, children: [.leaf(pull), .leaf(PaneID("fourth"))], shares: [0.5, 0.5]),
      ], shares: [0.5, 0.5])
    let rows = PaneFrames.solve(grid, in: board, gap: 8, least: .zero).dividers.filter { $0.axis == .column }

    #expect(PaneSnap.settle(rows[1].middle + 80, for: rows[1], among: rows, gap: 8).snapped == false)
    #expect(PaneSnap.settle(rows[0].middle + 4, for: rows[1], among: rows, gap: 8).position == rows[0].middle)
  }

  @Test func focusMovesToTheNeighbourSharingTheLongestEdge() {
    let frames = mainBoard.frames(in: board)

    #expect(frames.neighbor(of: chat, .right, recent: []) == pull)
    #expect(frames.neighbor(of: chat, .right, recent: [todos]) == pull)
    #expect(frames.neighbor(of: todos, .down, recent: []) == pull)
    #expect(frames.neighbor(of: pull, .left, recent: []) == chat)
    #expect(frames.neighbor(of: chat, .left, recent: []) == nil)
  }

  @Test(arguments: 0..<20) func equalNeighboursNeverFocusedAreReachedFromTheTop(_ run: Int) {
    let (from, top, bottom) = (PaneID("from \(run)"), PaneID("top \(run)"), PaneID("bottom \(run)"))
    let stack = PaneNode.split(axis: .column, children: [.leaf(top), .leaf(bottom)], shares: [0.5, 0.5])
    let row = PaneNode.split(axis: .row, children: [.leaf(from), stack], shares: [0.5, 0.5])
    let frames = PaneFrames.solve(row, in: board, gap: 8, least: .zero)

    #expect(frames.neighbor(of: from, .right, recent: []) == top)
    #expect(frames.neighbor(of: from, .right, recent: [bottom]) == bottom)
  }

  @Test func maximizeFollowsFocusAndASplitRestores() throws {
    var workspace = mainBoard

    workspace.toggleMaximized(todos)
    workspace.focus(pull)

    #expect(workspace.maximized == pull)
    #expect(
      try #require(workspace.splitting(pull, .down, new: PaneID("new"), in: board.insetBy(dx: 0, dy: -400))).maximized
        == nil)

    workspace.toggleMaximized(pull)

    #expect(workspace.maximized == nil)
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

  @Test func aPaneMovesBesideAnotherAndTakesFocus() throws {
    let moved = try #require(mainBoard.moving(pull, beside: chat, .left, in: board))

    #expect(moved.panes == [pull, chat, todos])
    #expect(moved.focused == pull)
  }

  @Test func aMoveOntoItselfOrIntoTooLittleRoomIsRefused() {
    #expect(mainBoard.moving(pull, beside: pull, .left, in: board) == nil)
    #expect(mainBoard.moving(pull, beside: todos, .right, in: board) == nil)
  }

  @Test func aPaneFromAnotherTabIsNotMovedWithinThisOne() {
    let foreign = PaneID("foreign")
    let wide = CGRect(x: 0, y: 0, width: 2400, height: 1600)

    #expect(mainBoard.moving(foreign, beside: chat, .left, in: wide) == nil)
    #expect(mainBoard.moving(foreign, along: .down, in: wide) == nil)
  }

  @Test func aNewPaneFitsWhereItIsAskedOrBesideTheLargestPane() throws {
    let new = PaneID("new")
    let asked = try #require(
      mainBoard.fitting(new, first: [(todos, .right), (pull, .down)], in: board.insetBy(dx: 0, dy: -300)))
    let largest = try #require(mainBoard.fitting(new, first: [(todos, .right)], in: board))

    #expect(asked.panes == [chat, todos, pull, new])
    #expect(largest.panes == [chat, new, todos, pull])
    #expect(mainBoard.fitting(new, first: [], in: CGRect(x: 0, y: 0, width: 400, height: 300)) == nil)
  }

  @Test func aPaneMovesToAnEdgeOfTheWholeLayout() throws {
    let moved = try #require(mainBoard.moving(todos, along: .down, in: board))

    #expect(moved.panes == [chat, pull, todos])
    #expect(moved.frames(in: board).panes[todos]?.width == board.width)
  }

  @Test func twoPanesSwapPlacesAndKeepEachOthersRoom() throws {
    let swapped = try #require(mainBoard.swapping(pull, with: chat))

    #expect(swapped.panes == [pull, todos, chat])
    #expect(swapped.frames(in: board).panes[pull] == mainBoard.frames(in: board).panes[chat])
    #expect(swapped.focused == pull)
    #expect(mainBoard.swapping(chat, with: chat) == nil)
  }

  @Test func aSnapPointBlockedByMinimumSizeDoesNotSnap() throws {
    let narrow = CGRect(x: 0, y: 0, width: 700, height: 816)
    let divider = try #require(mainBoard.frames(in: narrow).dividers.first { $0.axis == .row })
    let quarter = divider.position(of: 0.25, gap: 8)
    let settled = PaneSnap.settle(quarter, for: divider, among: [divider], gap: 8)

    #expect(!settled.snapped)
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
