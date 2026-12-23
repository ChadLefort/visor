import Foundation
import Testing

@testable import VisorKit

private struct TalkEyeCases: Decodable {
  struct Step: Decodable {
    let phase: String
    let level: Double
    let frames: Int
    let x: Double
    let y: Double
    let lid: Double
    let glow: Double
  }

  struct Dots: Decodable {
    struct Shown: Decodable {
      let x: Int
      let y: Int
      let needs: Double
      let strength: Double
      let quiet: Double
      let loud: Double
    }

    let cells: Int
    let radius: Double
    let reach: Double
    let count: Int
    let every: Int
    let shown: [Shown]
  }

  let start: Double
  let fps: Double
  let steps: [Step]
  let dots: Dots
}

private func near(_ one: Double, _ other: Double) -> Bool { abs(one - other) < 1e-6 }

@Test func theTalkingEyeMovesThroughThePhasesAsTheWebDoes() throws {
  let cases: TalkEyeCases = try sharedFixture("packages/brand/src/talk-eye/talk-eye.fixtures.json")
  var gaze = TalkGaze()
  var frame = 0.0

  for step in cases.steps {
    let phase = try #require(TalkGaze.Phase(rawValue: step.phase))

    for _ in 0..<step.frames {
      gaze.step(at: cases.start + frame / cases.fps, phase: phase, level: step.level)
      frame += 1
    }

    #expect(near(gaze.look.x, step.x) && near(gaze.look.y, step.y))
    #expect(near(gaze.look.lid, step.lid))
    #expect(near(gaze.glow, step.glow))
  }
}

@Test func theDotsAroundTheTalkingEyeAnswerTheVoiceAsTheWebsDo() throws {
  let cases: TalkEyeCases = try sharedFixture("packages/brand/src/talk-eye/talk-eye.fixtures.json")
  let drawn = TalkDots(cells: cases.dots.cells, radius: cases.dots.radius, reach: cases.dots.reach)

  #expect(drawn.dots.count == cases.dots.count)

  for (index, shown) in cases.dots.shown.enumerated() {
    let dot = drawn.dots[index * cases.dots.every]

    #expect(dot.index == shown.y * cases.dots.cells + shown.x)
    #expect(near(dot.needs, shown.needs) && near(dot.strength, shown.strength))
    #expect(near(dot.light(0.4), shown.quiet) && near(dot.light(1), shown.loud))
  }
}

@Test func theTalkingEyeSleepsBetweenGlancesOnlyWhileNobodyTalks() {
  for phase in TalkGaze.Phase.allCases {
    var gaze = TalkGaze()
    var slept = false

    for frame in 0..<300 {
      let time = 100 + Double(frame) / 30

      gaze.step(at: time, phase: phase, level: 0)
      slept = slept || gaze.nextMove(after: time) != nil
    }

    #expect(slept == (phase == .calm || phase == .still))
  }
}
