import CoreGraphics
import Testing

@testable import VisorKit

private func pane(_ id: String, _ rect: [Double], floating: Bool = false) -> RexSessions.Pane {
  RexSessions.Pane(
    paneKey: "rex:\(id)", id: id, label: id, program: nil, chatHarness: nil, status: .idle, rect: rect,
    floating: floating)
}

private func window(_ panes: RexSessions.Pane...) -> RexSessions.Window {
  RexSessions.Window(id: "window", label: "", focused: nil, panes: panes)
}

private let size = CGSize(width: 200, height: 100)

@Test func readsTwoSideBySidePanesLeftToRight() {
  let split = window(pane("right", [0.5, 0, 0.5, 1]), pane("left", [0, 0, 0.5, 1]))

  #expect(split.readingOrder.map(\.id) == ["left", "right"])
}

@Test func readsThreePanesAcrossThenDown() {
  let split = window(
    pane("bottom", [0.55, 0.5, 0.45, 0.5]), pane("left", [0, 0, 0.55, 1]), pane("top", [0.55, 0, 0.45, 0.5]))

  #expect(split.readingOrder.map(\.id) == ["left", "top", "bottom"])
}

@Test func readsFourPanesRowByRow() {
  let grid = window(
    pane("d", [0.5, 0.5, 0.5, 0.5]), pane("c", [0, 0.5, 0.5, 0.5]), pane("b", [0.5, 0, 0.5, 0.5]),
    pane("a", [0, 0, 0.5, 0.5]))

  #expect(grid.readingOrder.map(\.id) == ["a", "b", "c", "d"])
}

@Test func readsASlightlyUnevenSplitAsOneRow() {
  let uneven = window(pane("right", [0.5, 0, 0.5, 1]), pane("left", [0, 0.02, 0.5, 0.98]))

  #expect(uneven.readingOrder.map(\.id) == ["left", "right"])
}

@Test func readsFloatingPanesLast() {
  let floated = window(pane("float", [0.3, 0.3, 0.4, 0.4], floating: true), pane("a", [0, 0, 1, 1]))

  #expect(floated.readingOrder.map(\.id) == ["a", "float"])
  #expect(floated.stacked.map(\.id) == ["a", "float"])
}

@Test func stepsAlongTheReadingOrderWithoutWrapping() {
  let split = window(pane("left", [0, 0, 0.5, 1]), pane("right", [0.5, 0, 0.5, 1]))

  #expect(split.pane(from: "left", step: 1)?.id == "right")
  #expect(split.pane(from: "right", step: -1)?.id == "left")
  #expect(split.pane(from: "right", step: 1) == nil)
  #expect(split.pane(from: "left", step: -1) == nil)
  #expect(split.pane(from: "gone", step: 1) == nil)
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
