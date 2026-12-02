import CoreGraphics
import Testing

@testable import VisorKit

private func pane(_ id: String, _ rect: [Double], floating: Bool = false) -> RexSessions.Pane {
  RexSessions.Pane(
    paneKey: "rex:\(id)", id: id, label: id, program: nil, chatHarness: nil, status: .idle, rect: rect,
    floating: floating)
}

private func session(_ windows: [RexSessions.Pane]...) -> RexSessions.Session {
  RexSessions.Session(
    id: "session:1", label: "", active: nil,
    windows: windows.enumerated().map {
      RexSessions.Window(id: "window:\($0.offset)", label: "", focused: nil, panes: $0.element)
    })
}

private func tiling(_ panes: RexSessions.Pane...) -> RexSplit? {
  RexSplit(tiling: panes.map { ($0.id, $0.frame(in: RexSplit.whole.size)) })
}

private func layout(_ tiles: [RexTile]?) -> [String: [Double]] {
  Dictionary(
    uniqueKeysWithValues: (tiles ?? []).map {
      ($0.id, [$0.frame.minX, $0.frame.minY, $0.frame.width, $0.frame.height].map { ($0 * 100).rounded() / 100 })
    })
}

@Test func rebuildsASplitFromItsPanes() {
  #expect(
    tiling(pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1]))
      == .split(.across, ratio: 0.5, first: .pane("a"), second: .pane("b")))
  #expect(
    tiling(pane("a", [0, 0, 0.6, 1]), pane("b", [0.6, 0, 0.4, 0.5]), pane("c", [0.6, 0.5, 0.4, 0.5]))
      == .split(
        .across, ratio: 0.6, first: .pane("a"), second: .split(.down, ratio: 0.5, first: .pane("b"), second: .pane("c"))
      ))
}

@Test func rebuildsThreeColumnsAroundTheMiddleCut() {
  let tree = tiling(pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.25, 1]), pane("c", [0.75, 0, 0.25, 1]))

  #expect(
    tree
      == .split(
        .across, ratio: 0.5, first: .pane("a"),
        second: .split(.across, ratio: 0.5, first: .pane("b"), second: .pane("c"))))
}

@Test func refusesALayoutNoCutRunsAcross() {
  let pinwheel = tiling(
    pane("a", [0, 0, 0.6, 0.4]), pane("b", [0.6, 0, 0.4, 0.6]), pane("c", [0.4, 0.6, 0.6, 0.4]),
    pane("d", [0, 0.4, 0.4, 0.6]), pane("e", [0.4, 0.4, 0.2, 0.2]))

  #expect(pinwheel == nil)
}

@Test func givesARemovedPanesRoomToItsSibling() {
  let tree = RexSplit.split(
    .across, ratio: 0.6, first: .pane("a"), second: .split(.down, ratio: 0.5, first: .pane("b"), second: .pane("c")))

  #expect(tree.removing("b") == .split(.across, ratio: 0.6, first: .pane("a"), second: .pane("c")))
  #expect(tree.removing("a") == .split(.down, ratio: 0.5, first: .pane("b"), second: .pane("c")))
  #expect(RexSplit.pane("a").removing("a") == nil)
  #expect(tree.removing("gone") == tree)
}

@Test func insertsAPaneOnEachSideOfItsTarget() {
  #expect(
    RexSplit.pane("a").inserting("m", onto: "a", side: .left)
      == .split(.across, ratio: 0.5, first: .pane("m"), second: .pane("a")))
  #expect(
    RexSplit.pane("a").inserting("m", onto: "a", side: .right)
      == .split(.across, ratio: 0.5, first: .pane("a"), second: .pane("m")))
  #expect(
    RexSplit.pane("a").inserting("m", onto: "a", side: .top)
      == .split(.down, ratio: 0.5, first: .pane("m"), second: .pane("a")))
  #expect(
    RexSplit.pane("a").inserting("m", onto: "a", side: .bottom)
      == .split(.down, ratio: 0.5, first: .pane("a"), second: .pane("m")))
}

@Test func decidesWhatLettingGoDoes() {
  let rex = session([pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1])], [pane("c", [0, 0, 1, 1])])
  let a = rex.windows[0].panes[0]
  let c = rex.windows[1].panes[0]

  #expect(rex.move(of: "a", over: c, side: .bottom) == .split(onto: "c", side: .bottom))
  #expect(rex.move(of: "a", over: a, side: .left) == .putBack)
  #expect(rex.move(of: "a", over: nil, side: .left) == .breakOut)
  #expect(rex.move(of: "c", over: nil, side: .left) == nil)
  #expect(rex.move(of: "c", over: pane("f", [0, 0, 0.3, 0.3], floating: true), side: .left) == nil)
}

@Test func previewsASplitInAnotherTab() {
  let rex = session([pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1])], [pane("c", [0, 0, 1, 1])])

  #expect(
    layout(rex.layout(after: .split(onto: "c", side: .bottom), of: "a")) == [
      "c": [0, 0, 1, 0.5], "a": [0, 0.5, 1, 0.5],
    ])
}

@Test func previewsASplitWithinItsOwnTab() {
  let rex = session([pane("a", [0, 0, 0.6, 1]), pane("b", [0.6, 0, 0.4, 0.5]), pane("c", [0.6, 0.5, 0.4, 0.5])])

  #expect(
    layout(rex.layout(after: .split(onto: "b", side: .left), of: "c"))
      == ["a": [0, 0, 0.6, 1], "c": [0.6, 0, 0.2, 1], "b": [0.8, 0, 0.2, 1]])
}

@Test func previewsAFloatingPaneStayingPut() {
  let rex = session([
    pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1]), pane("f", [0.3, 0.3, 0.4, 0.4], floating: true),
  ])
  let tiles = rex.layout(after: .split(onto: "b", side: .top), of: "a")

  #expect(layout(tiles) == ["b": [0, 0.5, 1, 0.5], "a": [0, 0, 1, 0.5], "f": [0.3, 0.3, 0.4, 0.4]])
  #expect(tiles?.last?.floating == true)
}

@Test func previewsABreakOutAndNothingForPuttingBack() {
  let rex = session([pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1])])

  #expect(layout(rex.layout(after: .breakOut, of: "a")) == ["a": [0, 0, 1, 1]])
  #expect(rex.layout(after: .putBack, of: "a") == nil)
}
