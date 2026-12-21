import CoreGraphics
import Foundation
import Testing

@testable import VisorKit

private func pane(_ id: String, _ rect: [Double], floating: Bool = false) -> RexSessions.Pane {
  RexSessions.Pane(
    paneKey: "rex:\(id)", id: id, label: id, program: nil, chatHarness: nil, status: .idle, rect: rect,
    floating: floating)
}

private func window(_ layout: RexSplit?, _ panes: RexSessions.Pane...) -> RexSessions.Window {
  RexSessions.Window(id: "window:\(panes.first?.id ?? "")", label: "", focused: nil, layout: layout, panes: panes)
}

private func session(_ windows: RexSessions.Window...) -> RexSessions.Session {
  RexSessions.Session(id: "session:1", label: "", active: nil, windows: windows)
}

private func across(_ first: RexSplit, _ second: RexSplit, ratio: Double = 0.5) -> RexSplit {
  .split(.across, ratio: ratio, first: first, second: second)
}

private func down(_ first: RexSplit, _ second: RexSplit, ratio: Double = 0.5) -> RexSplit {
  .split(.down, ratio: ratio, first: first, second: second)
}

private func layout(_ tiles: [RexTile]?) -> [String: [Double]] {
  Dictionary(
    uniqueKeysWithValues: (tiles ?? []).map {
      ($0.id, [$0.frame.minX, $0.frame.minY, $0.frame.width, $0.frame.height].map { ($0 * 100).rounded() / 100 })
    })
}

private func decoded(_ json: String) throws -> RexSessions.Window {
  try VisorClient.decoder.decode(RexSessions.Window.self, from: Data(json.utf8))
}

private func wirePane(_ id: String, _ rect: String) -> String {
  #"{"id":"\#(id)","paneKey":"\#(id)","label":"\#(id)","status":"idle","rect":\#(rect),"floating":false}"#
}

@Test func readsRexsSplitTree() throws {
  let window = try decoded(
    #"""
    {"id":"w","label":"","focused":null,"zoomed":null,"panes":[],
     "layout":{"split":{"direction":"horizontal","ratio":0.7,"before":{"pane":"a"},
       "after":{"split":{"direction":"vertical","ratio":0.4,"before":{"pane":"b"},"after":{"pane":"c"}}}}}}
    """#)

  #expect(window.layout == across(.pane("a"), down(.pane("b"), .pane("c"), ratio: 0.4), ratio: 0.7))
  #expect(try decoded(#"{"id":"w","label":"","focused":null,"zoomed":null,"layout":null,"panes":[]}"#).layout == nil)
}

@Test func givesARemovedPanesRoomToItsSibling() {
  let tree = across(.pane("a"), down(.pane("b"), .pane("c")), ratio: 0.6)

  #expect(tree.removing("b") == across(.pane("a"), .pane("c"), ratio: 0.6))
  #expect(tree.removing("a") == down(.pane("b"), .pane("c")))
  #expect(RexSplit.pane("a").removing("a") == nil)
  #expect(tree.removing("gone") == tree)
}

@Test func insertsAPaneOnEachSideOfItsTarget() {
  #expect(RexSplit.pane("a").inserting("m", onto: "a", side: .left) == across(.pane("m"), .pane("a")))
  #expect(RexSplit.pane("a").inserting("m", onto: "a", side: .right) == across(.pane("a"), .pane("m")))
  #expect(RexSplit.pane("a").inserting("m", onto: "a", side: .top) == down(.pane("m"), .pane("a")))
  #expect(RexSplit.pane("a").inserting("m", onto: "a", side: .bottom) == down(.pane("a"), .pane("m")))
}

@Test func decidesWhatLettingGoDoes() {
  let rex = session(
    window(across(.pane("a"), .pane("b")), pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1])),
    window(.pane("c"), pane("c", [0, 0, 1, 1])))
  let a = rex.windows[0].panes[0]
  let c = rex.windows[1].panes[0]

  #expect(rex.move(of: "a", over: c, side: .bottom) == .split(onto: "c", side: .bottom))
  #expect(rex.move(of: "a", over: a, side: .left) == .putBack)
  #expect(rex.move(of: "a", over: nil, side: .left) == .breakOut)
  #expect(rex.move(of: "c", over: nil, side: .left) == nil)
  #expect(rex.move(of: "c", over: pane("f", [0, 0, 0.3, 0.3], floating: true), side: .left) == nil)
}

@Test func aPaneAloneInItsTabMovesTheTabOntoAnother() {
  let rex = session(
    window(across(.pane("a"), .pane("b")), pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1])),
    window(.pane("c"), pane("c", [0, 0, 1, 1])),
    window(.pane("d"), pane("d", [0, 0, 1, 1])))

  #expect(
    rex.move(of: "d", ontoTab: "window:a")
      == .reorder(window: "window:d", onto: "window:a", order: ["window:d", "window:a", "window:c"]))
  #expect(
    rex.move(of: "c", ontoTab: "window:d")
      == .reorder(window: "window:c", onto: "window:d", order: ["window:a", "window:d", "window:c"]))
  #expect(rex.move(of: "c", ontoTab: "window:c") == nil)
  #expect(rex.move(of: "a", ontoTab: "window:c") == nil)
}

@Test func previewsASplitInAnotherTab() {
  let rex = session(
    window(across(.pane("a"), .pane("b")), pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1])),
    window(.pane("c"), pane("c", [0, 0, 1, 1])))

  #expect(
    layout(rex.layout(after: .split(onto: "c", side: .bottom), of: "a")) == [
      "c": [0, 0, 1, 0.5], "a": [0, 0.5, 1, 0.5],
    ])
}

@Test func previewsASplitWithinItsOwnTab() {
  let rex = session(
    window(
      across(.pane("a"), down(.pane("b"), .pane("c")), ratio: 0.6), pane("a", [0, 0, 0.6, 1]),
      pane("b", [0.6, 0, 0.4, 0.5]), pane("c", [0.6, 0.5, 0.4, 0.5])))

  #expect(
    layout(rex.layout(after: .split(onto: "b", side: .left), of: "c"))
      == ["a": [0, 0, 0.6, 1], "c": [0.6, 0, 0.2, 1], "b": [0.8, 0, 0.2, 1]])
}

// oxlint-disable-next-line visor/comments -- Rex's layout tree, not the rectangles, decides which pane spans
// Two 2x2 tabs, one split down first and one across first, have the same rectangles, so only Rex's tree tells
// which pane spans the top once one of the four moves.
@Test func previewsAMoveInATwoByTwoFromRexsTree() throws {
  let quarter = { (x: Int, y: Int) in "[\(Double(x) / 2),\(Double(y) / 2),0.5,0.5]" }
  let rows = try decoded(
    #"""
    {"id":"w","label":"","focused":null,"zoomed":null,
     "layout":{"split":{"direction":"vertical","ratio":0.5,
       "before":{"split":{"direction":"horizontal","ratio":0.5,"before":{"pane":"a"},"after":{"pane":"b"}}},
       "after":{"split":{"direction":"horizontal","ratio":0.5,"before":{"pane":"c"},"after":{"pane":"d"}}}}},
     "panes":[\#(wirePane("a", quarter(0, 0))),\#(wirePane("b", quarter(1, 0))),
       \#(wirePane("c", quarter(0, 1))),\#(wirePane("d", quarter(1, 1)))]}
    """#)

  #expect(
    layout(session(rows).layout(after: .split(onto: "d", side: .bottom), of: "a")) == [
      "b": [0, 0, 1, 0.5], "c": [0, 0.5, 0.5, 0.5], "d": [0.5, 0.5, 0.5, 0.25], "a": [0.5, 0.75, 0.5, 0.25],
    ])
}

@Test func keepsTheRoomOfABlockThatIsntATerminal() {
  let rex = session(
    window(
      across(.pane("a"), down(.pane("b"), .pane("notes"))), pane("a", [0, 0, 0.5, 1]),
      pane("b", [0.5, 0, 0.5, 0.5])))

  #expect(
    layout(rex.layout(after: .split(onto: "b", side: .right), of: "a"))
      == ["b": [0, 0, 0.5, 0.5], "a": [0.5, 0, 0.5, 0.5]])
}

@Test func previewsNothingForATabWithoutItsSplits() {
  let rex = session(window(nil, pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1])))

  #expect(rex.layout(after: .split(onto: "b", side: .top), of: "a") == nil)
}

@Test func previewsAFloatingPaneStayingPut() {
  let rex = session(
    window(
      across(.pane("a"), .pane("b")), pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1]),
      pane("f", [0.3, 0.3, 0.4, 0.4], floating: true)))
  let tiles = rex.layout(after: .split(onto: "b", side: .top), of: "a")

  #expect(layout(tiles) == ["b": [0, 0.5, 1, 0.5], "a": [0, 0, 1, 0.5], "f": [0.3, 0.3, 0.4, 0.4]])
  #expect(tiles?.last?.floating == true)
}

@Test func previewsABreakOutAndNothingForPuttingBack() {
  let rex = session(
    window(across(.pane("a"), .pane("b")), pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1])))

  #expect(layout(rex.layout(after: .breakOut, of: "a")) == ["a": [0, 0, 1, 1]])
  #expect(rex.layout(after: .putBack, of: "a") == nil)
}
