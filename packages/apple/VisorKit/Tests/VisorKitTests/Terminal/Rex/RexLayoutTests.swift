import CoreGraphics
import Testing

@testable import VisorKit

private func pane(_ id: String, _ rect: [Double], floating: Bool = false) -> RexSessions.Pane {
  RexSessions.Pane(
    paneKey: "rex:\(id)", id: id, label: id, program: nil, chatHarness: nil, status: .idle, rect: rect,
    floating: floating)
}

private func window(_ panes: RexSessions.Pane...) -> RexSessions.Window {
  RexSessions.Window(id: "window", label: "", focused: nil, layout: nil, panes: panes)
}

private let size = CGSize(width: 200, height: 100)

@Test func stacksFloatingPanesOverTheTiles() {
  let floated = window(pane("float", [0.3, 0.3, 0.4, 0.4], floating: true), pane("a", [0, 0, 1, 1]))

  #expect(floated.stacked.map(\.id) == ["a", "float"])
}

@Test func stepsThroughPanesInTheOrderRexSendsWithoutWrapping() {
  let columns = window(
    pane("e", [0, 0, 0.5, 0.5]), pane("g", [0, 0.5, 0.5, 0.5]), pane("f", [0.5, 0, 0.5, 0.5]),
    pane("h", [0.5, 0.5, 0.5, 0.5]))

  #expect(columns.pane(from: "g", step: 1)?.id == "f")
  #expect(columns.pane(from: "f", step: -1)?.id == "g")
  #expect(columns.pane(from: "h", step: 1) == nil)
  #expect(columns.pane(from: "e", step: -1) == nil)
  #expect(columns.pane(from: "gone", step: 1) == nil)
}

@Test func findsThePaneUnderAPoint() {
  let split = window(pane("left", [0, 0, 0.5, 1]), pane("right", [0.5, 0, 0.5, 1]))

  #expect(split.pane(at: CGPoint(x: 40, y: 50), in: size)?.id == "left")
  #expect(split.pane(at: CGPoint(x: 160, y: 50), in: size)?.id == "right")
  #expect(split.pane(at: CGPoint(x: 100, y: 50), in: size) != nil)
  #expect(split.pane(at: CGPoint(x: 250, y: 50), in: size) == nil)
  #expect(split.pane(at: CGPoint(x: 40, y: -5), in: size) == nil)
}

@Test func findsAFloatingPaneOverTheTileUnderIt() {
  let floated = window(pane("float", [0.25, 0.25, 0.5, 0.5], floating: true), pane("a", [0, 0, 1, 1]))

  #expect(floated.pane(at: CGPoint(x: 100, y: 50), in: size)?.id == "float")
  #expect(floated.pane(at: CGPoint(x: 10, y: 10), in: size)?.id == "a")
}

@Test func framesAPaneAsAFractionOfTheMap() {
  #expect(pane("a", [0.5, 0, 0.5, 0.5]).frame(in: size) == CGRect(x: 100, y: 0, width: 100, height: 50))
  #expect(pane("bad", [0.5, 0]).frame(in: size) == CGRect(origin: .zero, size: size))
}

@Test func aHeldMapPicksOnlyThePaneTheFingerMovesOnto() {
  let split = window(pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1]))
  var hover = RexPaneHover()

  hover.frame = CGRect(x: 100, y: 100, width: 200, height: 100)

  let came = [(250, 150), (253, 152), (150, 150), (260, 150), (270, 150)].map { x, y in
    hover.track(CGPoint(x: x, y: y), in: split) ? hover.hovered : nil
  }

  #expect(came == [nil, nil, "a", "b", nil])

  let picked = hover.release(in: split)
  let again = hover.release(in: split)

  #expect(picked?.id == "b")
  #expect(again == nil)
}

@Test func lettingGoWithoutMovingPicksNothing() {
  let split = window(pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1]))
  var hover = RexPaneHover()

  hover.frame = CGRect(origin: .zero, size: size)
  _ = hover.track(CGPoint(x: 150, y: 50), in: split)

  let picked = hover.release(in: split)

  #expect(picked == nil)
}

@Test func aCancelledHoldForgetsThePaneItWasOver() {
  let split = window(pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1]))
  var hover = RexPaneHover()

  hover.frame = CGRect(origin: .zero, size: size)
  _ = hover.track(CGPoint(x: 40, y: 50), in: split)
  _ = hover.track(CGPoint(x: 160, y: 50), in: split)

  let cancelled = hover.release(in: nil)
  let after = hover.release(in: split)

  #expect(cancelled == nil)
  #expect(after == nil)
}

@Test func aFingerOffTheMapHoversNoPane() {
  let split = window(pane("a", [0, 0, 0.5, 1]), pane("b", [0.5, 0, 0.5, 1]))
  var hover = RexPaneHover()

  hover.frame = CGRect(origin: .zero, size: size)
  _ = hover.track(CGPoint(x: 40, y: 50), in: split)
  _ = hover.track(CGPoint(x: 160, y: 50), in: split)
  _ = hover.track(CGPoint(x: 160, y: 300), in: split)

  let picked = hover.release(in: split)

  #expect(hover.hovered == nil)
  #expect(picked == nil)
}

@Test func resolvesNestedFramesWithGapAndPrunesNonTerminalBlocks() {
  let layout = RexSplit.split(
    .across, ratio: 0.6, first: .pane("a"),
    second: .split(.down, ratio: 0.5, first: .pane("b"), second: .pane("notes")))
  let split = RexSessions.Window(
    id: "w", label: "agents", focused: "a", layout: layout,
    panes: [pane("a", [0, 0, 0.6, 1]), pane("b", [0.6, 0, 0.4, 0.5])])
  let bounds = CGRect(x: 0, y: 0, width: 1008, height: 600)
  let frames = split.resolvedFrames(in: bounds, gap: 8)

  #expect(frames["a"] == CGRect(x: 0, y: 0, width: 600, height: 600))
  #expect(frames["b"] == CGRect(x: 608, y: 0, width: 400, height: 600))
  #expect(frames["notes"] == nil)

  let single = RexSessions.Window(
    id: "w2", label: "editor", focused: "only", layout: .pane("only"), panes: [pane("only", [0, 0, 1, 1])])

  #expect(single.resolvedFrames(in: bounds, gap: 8) == ["only": bounds])
}

@Test func movesBetweenNestedRexPanesAndStopsAtTheOuterEdge() {
  let layout = RexSplit.split(
    .across, ratio: 0.56, first: .pane("a"),
    second: .split(.down, ratio: 0.5, first: .pane("b"), second: .pane("c")))
  let three = RexSessions.Window(
    id: "w", label: "agents", focused: "a", layout: layout,
    panes: [pane("a", [0, 0, 0.56, 1]), pane("b", [0.56, 0, 0.44, 0.5]), pane("c", [0.56, 0.5, 0.44, 0.5])])

  #expect(three.neighbor(of: "a", .right, recent: ["b", "c"]) == "b")
  #expect(three.neighbor(of: "a", .right, recent: ["c", "b"]) == "c")
  #expect(three.neighbor(of: "b", .down) == "c")
  #expect(three.neighbor(of: "c", .up) == "b")
  #expect(three.neighbor(of: "c", .left) == "a")
  #expect(three.neighbor(of: "a", .left) == nil)
  #expect(three.neighbor(of: "b", .right) == nil)
  #expect(three.neighbor(of: "b", .up) == nil)
  #expect(three.neighbor(of: "c", .down) == nil)
  #expect(three.entryPane(from: .left) == "a")
  #expect(three.entryPane(from: .right, recent: ["c"]) == "c")
}

@Test func listsUniqueRunningProgramsWithoutShells() {
  let panes = [
    RexSessions.Pane(
      paneKey: "1", id: "1", label: "claude", program: "claude", chatHarness: "claude", status: .working,
      rect: [0, 0, 0.5, 1], floating: false),
    RexSessions.Pane(
      paneKey: "2", id: "2", label: "bun", program: "bun", chatHarness: nil, status: .idle,
      rect: [0.5, 0, 0.5, 0.5], floating: false),
    RexSessions.Pane(
      paneKey: "3", id: "3", label: "zsh", program: "zsh", chatHarness: nil, status: .idle,
      rect: [0.5, 0.5, 0.5, 0.5], floating: false),
    RexSessions.Pane(
      paneKey: "4", id: "4", label: "claude 2", program: "claude", chatHarness: "claude", status: .idle,
      rect: [0.5, 0.5, 0.5, 0.5], floating: false),
  ]
  let win = RexSessions.Window(id: "w", label: "agents", focused: "1", layout: nil, panes: panes)

  #expect(win.runningPrograms == ["claude", "bun"])
}
