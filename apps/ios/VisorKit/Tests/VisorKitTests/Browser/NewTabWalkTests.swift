import CoreGraphics
import Testing

@testable import VisorKit

struct NewTabWalkTests {
  private let frames = [
    "a": CGRect(x: 0, y: 0, width: 90, height: 80),
    "b": CGRect(x: 100, y: 0, width: 90, height: 80),
    "c": CGRect(x: 200, y: 0, width: 90, height: 80),
    "web": CGRect(x: 10, y: 120, width: 50, height: 30),
    "docs": CGRect(x: 70, y: 120, width: 50, height: 30),
    "other": CGRect(x: 210, y: 124, width: 50, height: 30),
    "row": CGRect(x: 0, y: 200, width: 290, height: 50),
  ]

  @Test func downAndUpReachTheNearestInTheNextLine() {
    #expect(NewTabWalk.next(from: "a", .down, frames: frames) == "web")
    #expect(NewTabWalk.next(from: "c", .down, frames: frames) == "other")
    #expect(NewTabWalk.next(from: "docs", .down, frames: frames) == "row")
    #expect(NewTabWalk.next(from: "other", .up, frames: frames) == "c")
    #expect(NewTabWalk.next(from: "row", .down, frames: frames) == nil)
  }

  @Test func theLeftOfTwoEquallyNearIsReached() {
    #expect(NewTabWalk.next(from: "docs", .up, frames: frames) == "a")
  }

  @Test func leftAndRightStayInTheLine() {
    #expect(NewTabWalk.next(from: "docs", .right, frames: frames) == "other")
    #expect(NewTabWalk.next(from: "docs", .left, frames: frames) == "web")
    #expect(NewTabWalk.next(from: "c", .right, frames: frames) == nil)
  }
}
