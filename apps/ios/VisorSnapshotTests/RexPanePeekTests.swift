import CoreGraphics
import Foundation
import Testing
import VisorKit

@testable import Visor

@MainActor
@Test func panePeekPicksOnlyThePaneTheFingerMovesOnto() throws {
  let window = try JSONDecoder().decode(
    RexSessions.Window.self,
    from: Data(
      #"""
      {"id":"w","label":"","focused":"a",
       "layout":{"split":{"direction":"horizontal","ratio":0.5,"before":{"pane":"a"},"after":{"pane":"b"}}},"panes":[
        {"id":"a","paneKey":"a","label":"a","status":"idle","rect":[0,0,0.5,1],"floating":false},
        {"id":"b","paneKey":"b","label":"b","status":"idle","rect":[0.5,0,0.5,1],"floating":false}]}
      """#.utf8))
  let peek = RexPanePeek(window: "w", list: RexList(), current: "a") { _ in }

  peek.frame = CGRect(x: 100, y: 100, width: 200, height: 100)
  peek.track(CGPoint(x: 250, y: 150), in: window)
  peek.track(CGPoint(x: 253, y: 152), in: window)
  #expect(peek.hovered == nil)

  peek.track(CGPoint(x: 150, y: 150), in: window)
  #expect(peek.hovered == "a")

  peek.track(CGPoint(x: 260, y: 150), in: window)
  #expect(peek.hovered == "b")
  #expect(peek.release(in: window)?.id == "b")
  #expect(peek.hovered == nil)
  #expect(peek.release(in: window) == nil)
}
