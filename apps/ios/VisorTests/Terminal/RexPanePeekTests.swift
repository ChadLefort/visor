import CoreGraphics
import Foundation
import Testing
import VisorKit

@testable import Visor

private let split = try? JSONDecoder().decode(
  RexSessions.Window.self,
  from: Data(
    #"""
    {"id":"w","label":"","focused":"a",
     "layout":{"split":{"direction":"horizontal","ratio":0.5,"before":{"pane":"a"},"after":{"pane":"b"}}},"panes":[
      {"id":"a","paneKey":"a","label":"a","status":"idle","rect":[0,0,0.5,1],"floating":false},
      {"id":"b","paneKey":"b","label":"b","status":"idle","rect":[0.5,0,0.5,1],"floating":false}]}
    """#.utf8))

@MainActor
@Test func lettingGoOverAPanePicksIt() throws {
  let window = try #require(split)
  var picked: [String] = []
  let peek = RexPanePeek(window: "w", list: RexList(), current: "a") { picked.append($0.id) }

  peek.frame = CGRect(x: 100, y: 100, width: 200, height: 100)
  peek.track(CGPoint(x: 150, y: 150), in: window)
  peek.track(CGPoint(x: 260, y: 150), in: window)
  #expect(peek.hovered == "b")

  let released = peek.released(in: window)

  #expect(released)
  #expect(picked == ["b"])
  #expect(peek.hovered == nil)
}

@MainActor
@Test func lettingGoWithoutMovingLeavesThePanesOpen() throws {
  let window = try #require(split)
  var picked: [String] = []
  let peek = RexPanePeek(window: "w", list: RexList(), current: "a") { picked.append($0.id) }

  peek.frame = CGRect(x: 100, y: 100, width: 200, height: 100)
  peek.track(CGPoint(x: 260, y: 150), in: window)

  let released = peek.released(in: window)

  #expect(!released)
  #expect(picked.isEmpty)
}
