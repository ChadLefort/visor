import CoreGraphics
import Testing

@testable import VisorKit

struct PanesButtonSpotTests {
  private let iphone = PhoneWindow(size: CGSize(width: 402, height: 874), top: 62, bottom: 34)

  @Test func restsByAnyEdgeUnderTheClock() {
    let spot = PanesButtonSpot(window: iphone, keyboard: nil)
    let half = PanesButtonSpot.side / 2
    let top = spot.rest(across: 0, height: 0)
    let bottom = spot.rest(across: 1, height: 1)

    #expect((62...70).contains(top.y - half))
    #expect((0...8).contains(top.x - half))
    #expect((840...874).contains(bottom.y + half))
    #expect((394...402).contains(bottom.x + half))
  }

  @Test func movesAboveTheMessageBoxWhileTyping() {
    let typing = PanesButtonSpot(window: iphone, keyboard: 538)

    #expect(typing.rest(across: 1, height: 1).y < 538 - 100)
  }

  @Test func staysWhereItIsLetGo() {
    let spot = PanesButtonSpot(window: iphone, keyboard: nil)
    let middle = CGPoint(x: 190, y: 420)
    let rest = spot.rest(across: spot.across(middle), height: spot.height(middle))

    #expect(abs(rest.x - middle.x) < 0.01)
    #expect(abs(rest.y - middle.y) < 0.01)
  }

  @Test func besideAnEdgeItStaysThereAsThePhoneTurns() {
    let upright = PanesButtonSpot(window: iphone, keyboard: nil)
    let sideways = PanesButtonSpot(window: PhoneWindow(size: CGSize(width: 874, height: 402)), keyboard: nil)
    let across = upright.across(upright.rest(across: 1, height: 0.3))

    #expect(sideways.rest(across: across, height: 0.3) == sideways.rest(across: 1, height: 0.3))
  }

  @Test func aSwipeClosesOnlyOnceItPushesTheButtonOffASide() {
    let spot = PanesButtonSpot(window: iphone, keyboard: nil)
    let right = spot.rest(across: 1, height: 0.3)
    let left = spot.rest(across: 0, height: 0.3)
    let middle = CGPoint(x: 200, y: right.y)
    let thrown = CGPoint(x: 600, y: right.y)

    #expect(spot.leaves(from: right, at: CGPoint(x: right.x + 16, y: right.y + 3), heading: thrown))
    #expect(spot.leaves(from: left, at: CGPoint(x: left.x - 16, y: left.y), heading: CGPoint(x: -200, y: left.y)))
    #expect(spot.leaves(from: middle, at: CGPoint(x: 392, y: right.y), heading: thrown))
    #expect(!spot.leaves(from: middle, at: CGPoint(x: 330, y: right.y), heading: thrown))
    #expect(!spot.leaves(from: right, at: CGPoint(x: right.x + 6, y: right.y), heading: thrown))
  }

  @Test func movingItAlongAnEdgeKeepsThePane() {
    let spot = PanesButtonSpot(window: iphone, keyboard: nil)
    let right = spot.rest(across: 1, height: 0.3)
    let drifted = CGPoint(x: right.x + 18, y: right.y + 160)

    #expect(!spot.leaves(from: right, at: drifted, heading: CGPoint(x: 520, y: right.y + 400)))
    #expect(!spot.leaves(from: right, at: CGPoint(x: right.x + 18, y: right.y), heading: CGPoint(x: 395, y: right.y)))
  }

  @Test func heldHalfOffASideItCloses() {
    let spot = PanesButtonSpot(window: iphone, keyboard: nil)
    let edge = CGPoint(x: 1, y: 330)

    #expect(spot.leaves(from: spot.rest(across: 1, height: 0.3), at: edge, heading: edge))
    #expect(!spot.isOff(CGPoint(x: 6, y: 330)))
  }

  @Test func onASidewaysDuoItsSideIsTheColumn() {
    let window = PhoneWindow(size: CGSize(width: 951, height: 669), bottom: 21, trailing: 84)
    let spot = PanesButtonSpot(window: window, keyboard: nil)

    #expect(spot.rest(across: 1, height: 0.3).x + PanesButtonSpot.side / 2 < window.size.width - 84)
  }
}
