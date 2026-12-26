import CoreGraphics
import Testing

@testable import VisorKit

struct PanesButtonSpotTests {
  private let iphone = PhoneWindow(size: CGSize(width: 402, height: 874), top: 62, bottom: 34)

  @Test func restsByAnyEdgeUnderTheClock() {
    let spot = PanesButtonSpot(window: iphone, keyboard: nil)
    let half = PanesButtonSpot.side / 2
    let top = spot.rest(leading: true, height: 0)
    let bottom = spot.rest(leading: false, height: 1)

    #expect((62...70).contains(top.y - half))
    #expect((0...8).contains(top.x - half))
    #expect((840...874).contains(bottom.y + half))
    #expect((394...402).contains(bottom.x + half))
  }

  @Test func movesAboveTheMessageBoxWhileTyping() {
    let typing = PanesButtonSpot(window: iphone, keyboard: 538)

    #expect(typing.rest(leading: false, height: 1).y < 538 - 100)
  }

  @Test func aFlickClosesOnlyOffTheSideItRestsAt() {
    let spot = PanesButtonSpot(window: iphone, keyboard: nil)
    let right = spot.rest(leading: false, height: 0.3)
    let left = spot.rest(leading: true, height: 0.3)
    let up = CGPoint(x: right.x + 70, y: right.y - 300)

    #expect(spot.leaves(from: right, at: right, heading: CGPoint(x: 460, y: right.y)))
    #expect(spot.leaves(from: left, at: left, heading: CGPoint(x: -60, y: left.y)))
    #expect(!spot.leaves(from: right, at: right, heading: up))
    #expect(!spot.leaves(from: right, at: CGPoint(x: 60, y: 330), heading: CGPoint(x: -50, y: 340)))
  }

  @Test func heldAtTheVeryEdgeItIsOffWhicheverSideItCameFrom() {
    let spot = PanesButtonSpot(window: iphone, keyboard: nil)
    let edge = CGPoint(x: 2, y: 330)

    #expect(spot.leaves(from: spot.rest(leading: false, height: 0.3), at: edge, heading: edge))
    #expect(!spot.isOff(spot.rest(leading: true, height: 0.3)))
  }

  @Test func onASidewaysDuoItsSideIsTheColumn() {
    let window = PhoneWindow(size: CGSize(width: 951, height: 669), bottom: 21, trailing: 84)
    let spot = PanesButtonSpot(window: window, keyboard: nil)

    #expect(spot.rest(leading: false, height: 0.3).x + PanesButtonSpot.side / 2 < window.size.width - 84)
  }
}
