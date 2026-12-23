import CoreGraphics
import Foundation

struct TalkEyeRules: Decodable, Sendable {
  struct Phase: Decodable, Sendable {
    let glance: Double
    let scan: Double
    let glow: Double
    let voice: Double
  }

  struct Dots: Decodable, Sendable {
    let crowd: Double
    let base: Double
    let fade: Double
  }

  private let phases: [String: Phase]
  let ease: Double
  let settled: Double
  let scanEvery: Double
  let rise: Double
  let fall: Double
  let dots: Dots

  static var shared: TalkEyeRules { Contract.shared.talkEye }

  subscript(phase: TalkGaze.Phase) -> Phase {
    phases[phase.rawValue] ?? Phase(glance: 0, scan: 0, glow: 0, voice: 0)
  }
}

public struct TalkGaze: Sendable {
  public enum Phase: String, CaseIterable, Sendable { case calm, listening, thinking, speaking, still }

  public private(set) var look = EyeLook()
  public private(set) var glow = TalkEyeRules.shared[.calm].glow
  private let rules = TalkEyeRules.shared
  private var asleep = false

  public init() {}

  public mutating func step(at time: TimeInterval, phase: Phase, level: Double) {
    let now = rules[phase]
    let wandered = EyeGaze.wander(at: time)
    let across = wandered.x * now.glance + sin(time / rules.scanEvery * .pi * 2) * now.scan
    let down = wandered.y * now.glance
    let loud = now.glow + min(1, level) * now.voice

    look.x += (across - look.x) * rules.ease
    look.y += (down - look.y) * rules.ease

    let there = hypot(across - look.x, down - look.y) < rules.settled

    if there {
      look.x = across
      look.y = down
    }

    look.lid = EyeGaze.lid(at: time)
    glow += (loud - glow) * (loud > glow ? rules.rise : rules.fall)
    asleep = there && now.scan == 0 && now.voice == 0 && abs(loud - glow) < rules.settled / 2
  }

  public mutating func rest(_ phase: Phase) {
    look = EyeLook()
    glow = rules[phase].glow + rules[phase].voice / 2
  }

  public func nextMove(after time: TimeInterval) -> TimeInterval? {
    guard asleep, time.truncatingRemainder(dividingBy: EyeGaze.blinkEvery) >= EyeGaze.blink else { return nil }

    return min(EyeGaze.next(EyeGaze.blinkEvery, after: time), EyeGaze.next(EyeGaze.glance, after: time))
  }
}
