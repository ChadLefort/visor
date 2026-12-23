import CoreGraphics
import Foundation
import Testing

@testable import VisorKit

private let frame = 1.0 / 30

private func watch(
  _ gaze: inout EyeGaze, from start: TimeInterval, for seconds: TimeInterval, pointer: CGPoint? = .zero,
  typed: CGPoint? = nil
) -> [EyeLook] {
  (0..<Int(seconds / frame)).map {
    gaze.step(at: start + Double($0) * frame, pointer: pointer, typed: typed)

    return gaze.look
  }
}

@Test func theEyeFollowsThePointerThenGlancesOnceItHasBeenStillForThreeSeconds() {
  var gaze = EyeGaze()

  gaze.step(at: 100, pointer: .zero, typed: nil)

  let right = CGPoint(x: 400, y: 0)
  let still = watch(&gaze, from: 100.1, for: 2.9, pointer: right)

  #expect(still.last?.x == 1)
  #expect(still.last?.y == 0)

  let later = watch(&gaze, from: 103.2, for: 8, pointer: right)

  #expect(later.contains { $0.x < 0.5 })
}

@Test func theEyeStartsOutLookingStraightAhead() {
  var gaze = EyeGaze()
  let first = watch(&gaze, from: 100, for: 2.9, pointer: nil)

  #expect(first.allSatisfy { $0.x == 0 && $0.y == 0 })
  #expect(watch(&gaze, from: 103, for: 8, pointer: nil).contains { $0.x != 0 })
}

@Test func theEyeReadsTypedTextWithoutGlancingAndLooksUpAgainAfter() {
  var gaze = EyeGaze()
  let reading = watch(&gaze, from: 100, for: 12, typed: CGPoint(x: -0.5, y: 1))

  #expect(reading.suffix(300).allSatisfy { $0.x == -0.5 && $0.y == 1 })
  #expect(watch(&gaze, from: 112, for: 1.5).last.map { $0.x == 0 && $0.y == 0 } == true)
}

@Test func theEyeBlinksOnceEveryFourPointSevenSeconds() {
  var gaze = EyeGaze()
  let shut = watch(&gaze, from: 4.7 * 20 + 1, for: 47).map { $0.lid > 0 }

  #expect(zip(shut, shut.dropFirst()).count { !$0 && $1 } == 10)
  #expect(shut.count { $0 } < 90)
}

@Test func sleepingUntilTheNextMoveShowsWhatEveryFrameWouldHaveShown() {
  var everyFrame = EyeGaze()
  var sleeper = EyeGaze()
  var asleepUntil = 0.0
  var awake = 0
  let frames = 30 * 120

  for step in 0..<frames {
    let time = 100 + Double(step) * frame
    let pointer = CGPoint(x: step < 90 ? step : 90, y: 0)

    everyFrame.step(at: time, pointer: pointer, typed: nil)

    if time >= asleepUntil || step < 91 {
      awake += 1
      sleeper.step(at: time, pointer: pointer, typed: nil)
      asleepUntil = sleeper.nextMove(after: time) ?? 0
    }

    #expect(sleeper.look == everyFrame.look)
  }

  #expect(awake < frames * 6 / 10)
}

@Test func anInterruptedBlinkLeavesTheEyeOpen() {
  var gaze = EyeGaze()

  gaze.step(at: 4.7 * 20 + 0.13, pointer: .zero, typed: nil)
  #expect(gaze.look.lid > 0.9)

  gaze.openLid()
  #expect(gaze.look.lid == 0)
}

@Test func theEyeLooksAtAFingerFromItsFirstTouchAndAheadOnceItLifts() {
  var gaze = EyeGaze()

  gaze.step(at: 100, pointer: nil, typed: nil)

  let touched = watch(&gaze, from: 100.1, for: 2, pointer: CGPoint(x: 0, y: 400))

  #expect(touched.last?.y == 1)

  let lifted = watch(&gaze, from: 102.1, for: 2, pointer: nil)

  #expect(lifted.last?.x == 0)
  #expect(lifted.last?.y == 0)
}
