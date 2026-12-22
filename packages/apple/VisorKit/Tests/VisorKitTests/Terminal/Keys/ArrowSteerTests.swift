import CoreGraphics
import Testing

@testable import VisorKit

@Test func aTapOpensThePad() {
  var steer = ArrowSteer()

  steer.touched()
  steer.dragged(.zero)

  #expect(!steer.steering)
  #expect(steer.lifted())
}

@Test func holdingThenSlidingSteersWithoutOpeningThePad() {
  var steer = ArrowSteer()

  steer.touched()
  steer.held()
  steer.dragged(CGSize(width: 0, height: -40))

  #expect(steer.steering)
  #expect(steer.leaning == .up)
  #expect(!steer.lifted())
}

@Test func aQuickSlideSteersWithoutAHold() {
  var steer = ArrowSteer()

  steer.touched()
  steer.dragged(CGSize(width: 5, height: 0))
  #expect(!steer.steering)

  steer.dragged(CGSize(width: 20, height: 4))
  #expect(steer.steering)
  #expect(steer.leaning == .right)
}

@Test func aLeanHoldsUntilTheFingerComesBackNearTheMiddle() {
  var steer = ArrowSteer()

  steer.touched()
  steer.held()
  steer.dragged(CGSize(width: -14, height: 0))
  #expect(steer.leaning == nil)

  steer.dragged(CGSize(width: -17, height: 0))
  #expect(steer.leaning == .left)

  steer.dragged(CGSize(width: -11, height: 0))
  #expect(steer.leaning == .left)

  steer.dragged(CGSize(width: -9, height: 0))
  #expect(steer.leaning == nil)
}

@Test func theNextTouchAfterSteeringCanOpenThePad() {
  var steer = ArrowSteer()

  steer.touched()
  steer.held()
  steer.dragged(CGSize(width: 0, height: 30))
  steer.ended()
  #expect(!steer.steering)
  #expect(steer.leaning == nil)

  steer.touched()
  #expect(steer.lifted())
}
