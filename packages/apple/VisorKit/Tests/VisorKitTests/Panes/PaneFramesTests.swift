import CoreGraphics
import Testing

@testable import VisorKit

struct PaneFramesTests {
  private let back = CGRect(x: 0, y: 0, width: 400, height: 300)

  @Test func aPaneNothingCoversIsLeftWhole() {
    #expect(PaneFrames.uncovered(back, by: [], radius: 14) == nil)
    #expect(PaneFrames.uncovered(back, by: [back.offsetBy(dx: 400, dy: 0)], radius: 14) == nil)
  }

  @Test func aPaneShowsNothingWhereOthersLieInFront() throws {
    let front = [CGRect(x: 200, y: 0, width: 400, height: 300), CGRect(x: 150, y: 100, width: 100, height: 100)]
    let left = try #require(PaneFrames.uncovered(back, by: front, radius: 14))

    #expect(left.contains(CGPoint(x: 100, y: 150)))
    #expect(!left.contains(CGPoint(x: 300, y: 150)))
    #expect(!left.contains(CGPoint(x: 170, y: 150)))
    #expect(!left.contains(CGPoint(x: 220, y: 150)))
  }

  @Test func aPaneThatIsAlmostGoneStillHasAShape() {
    let sliver = CGRect(x: 0, y: 0, width: 2, height: 300)

    #expect(PaneFrames.uncovered(sliver, by: [back], radius: 14)?.contains(CGPoint(x: 1, y: 150)) == false)
  }
}
