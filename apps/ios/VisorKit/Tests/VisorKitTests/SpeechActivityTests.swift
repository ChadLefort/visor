import Testing
import VisorKit

@Test func detectsSpeechThenEndsAfterPause() {
  var vad = SpeechActivity(pause: 1.3, patience: 8, maxDuration: 25)

  #expect(vad.feed(level: 0.01, at: 0.05) == .waiting)
  #expect(vad.feed(level: 0.01, at: 0.10) == .waiting)

  #expect(vad.feed(level: 0.35, at: 0.20) == .waiting)
  #expect(vad.feed(level: 0.40, at: 0.35) == .speaking)
  #expect(vad.spoke)

  #expect(vad.feed(level: 0.01, at: 1.50) == .speaking)
  #expect(vad.feed(level: 0.01, at: 1.66) == .ended)
}

@Test func hearsQuietSpeechFromAPhoneMicThroughDipsBetweenSyllables() {
  var vad = SpeechActivity(pause: 1.3, patience: 8, maxDuration: 25)

  for step in 1...6 {
    #expect(vad.feed(level: 0.006, at: Double(step) * 0.05) == .waiting)
  }

  #expect(vad.feed(level: 0.05, at: 0.35) == .waiting)
  #expect(vad.feed(level: 0.02, at: 0.40) == .waiting)
  #expect(vad.feed(level: 0.06, at: 0.45) == .waiting)
  #expect(vad.feed(level: 0.05, at: 0.50) == .speaking)
  #expect(vad.spoke)
}

@Test func ignoresBriefClickAndAdaptsToSteadyRoomHum() {
  var vad = SpeechActivity(pause: 1.3, patience: 8)

  for step in 1...6 {
    #expect(vad.feed(level: 0.06, at: Double(step) * 0.05) == .waiting)
  }

  // Sustained 0.12 triggers speech in a quiet room, but stays below the adapted 0.06 room hum.
  #expect(vad.feed(level: 0.12, at: 0.35) == .waiting)
  #expect(vad.feed(level: 0.12, at: 0.50) == .waiting)
  #expect(!vad.spoke)

  #expect(vad.feed(level: 0.45, at: 0.55) == .waiting)
  #expect(vad.feed(level: 0.06, at: 0.60) == .waiting)
  #expect(!vad.spoke)

  #expect(vad.feed(level: 0.06, at: 8.1) == .quiet)
}

@Test func capsDurationInNoisyEnvironments() {
  var vad = SpeechActivity(pause: 1.3, patience: 8, maxDuration: 20)

  #expect(vad.feed(level: 0.35, at: 0.05) == .waiting)
  #expect(vad.feed(level: 0.35, at: 0.20) == .speaking)
  #expect(vad.feed(level: 0.35, at: 20.0) == .ended)
}

@Test(arguments: [Float(0.10), Float(0.15)])
func steadyBackgroundNoiseAboveMinThresholdEndsAsQuiet(_ ambient: Float) {
  var vad = SpeechActivity(pause: 1.3, patience: 8, maxDuration: 25)
  var outcome: SpeechActivity.Outcome = .waiting

  for step in 1...160 {
    outcome = vad.feed(level: ambient, at: Double(step) * 0.05)

    if outcome != .waiting { break }
  }

  #expect(outcome == .quiet)
  #expect(!vad.spoke)
}

@Test func detectsSpeechAboveSteadyBackgroundNoiseThenEndsOnReturnToNoise() {
  var vad = SpeechActivity(pause: 1.3, patience: 8, maxDuration: 25)

  for step in 1...10 {
    #expect(vad.feed(level: 0.12, at: Double(step) * 0.05) == .waiting)
  }

  #expect(vad.feed(level: 0.25, at: 0.55) == .waiting)
  #expect(vad.feed(level: 0.25, at: 0.70) == .waiting)
  #expect(!vad.spoke)

  #expect(vad.feed(level: 0.45, at: 0.75) == .waiting)
  #expect(vad.feed(level: 0.50, at: 0.90) == .speaking)
  #expect(vad.spoke)

  #expect(vad.feed(level: 0.12, at: 2.10) == .speaking)
  #expect(vad.feed(level: 0.12, at: 2.25) == .ended)
}

@Test func risingSteadyAmbientNoiseAdaptsInsteadOfHoldingToMaxDuration() {
  var vad = SpeechActivity(pause: 1.3, patience: 8, maxDuration: 25)

  #expect(vad.feed(level: 0.01, at: 0.05) == .waiting)
  #expect(vad.feed(level: 0.01, at: 0.10) == .waiting)

  var endedAt: Double?

  for step in 3...120 {
    let time = Double(step) * 0.05
    let outcome = vad.feed(level: 0.14, at: time)

    if outcome == .ended || outcome == .quiet {
      endedAt = time
      break
    }
  }

  #expect(endedAt != nil)
  #expect((endedAt ?? 25) < 5)
}
