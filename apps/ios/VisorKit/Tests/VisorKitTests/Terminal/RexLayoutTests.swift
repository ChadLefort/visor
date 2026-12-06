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
