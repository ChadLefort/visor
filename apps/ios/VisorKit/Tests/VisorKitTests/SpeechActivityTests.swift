import Testing
import VisorKit

@Test func detectsSpeechThenEndsAfterPause() {
  var vad = SpeechActivity(pause: 1.3, patience: 8, maxDuration: 25)

  // Quiet room baseline.
  #expect(vad.feed(level: 0.01, at: 0.05) == .waiting)
  #expect(vad.feed(level: 0.01, at: 0.10) == .waiting)

  // Sustained speech clears threshold and triggers speaking after minSpeech.
  #expect(vad.feed(level: 0.35, at: 0.20) == .waiting)
  #expect(vad.feed(level: 0.40, at: 0.35) == .speaking)
  #expect(vad.spoke)

  // Still speaking while pausing under 1.3s.
  #expect(vad.feed(level: 0.01, at: 1.50) == .speaking)

  // Ends once pause reaches 1.3s past last speech (0.35 + 1.30 = 1.65).
  #expect(vad.feed(level: 0.01, at: 1.66) == .ended)
}

@Test func ignoresBriefClickAndAdaptsToSteadyRoomHum() {
  var vad = SpeechActivity(pause: 1.3, patience: 8)

  // Steady fan noise at 0.06 raises the adaptive threshold above 0.06.
  for step in 1...6 {
    #expect(vad.feed(level: 0.06, at: Double(step) * 0.05) == .waiting)
  }

  #expect(vad.threshold > 0.12)

  // A single 50ms spike doesn't false-trigger speech.
  #expect(vad.feed(level: 0.45, at: 0.40) == .waiting)
  #expect(vad.feed(level: 0.06, at: 0.45) == .waiting)
  #expect(!vad.spoke)

  // Waiting out patience returns quiet.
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
  #expect(vad.threshold > ambient)
}

@Test func detectsSpeechAboveSteadyBackgroundNoiseThenEndsOnReturnToNoise() {
  var vad = SpeechActivity(pause: 1.3, patience: 8, maxDuration: 25)

  // Steady 0.12 ambient hum adapts the floor above 0.12 without triggering speech.
  for step in 1...10 {
    #expect(vad.feed(level: 0.12, at: Double(step) * 0.05) == .waiting)
  }

  #expect(!vad.spoke)
  #expect(vad.threshold > 0.25)

  // Real speech bursts above the ambient floor trigger speaking.
  #expect(vad.feed(level: 0.45, at: 0.55) == .waiting)
  #expect(vad.feed(level: 0.50, at: 0.70) == .speaking)
  #expect(vad.spoke)

  // Returning to the 0.12 ambient noise holds during pause and finishes cleanly once pause elapses.
  #expect(vad.feed(level: 0.12, at: 1.90) == .speaking)
  #expect(vad.feed(level: 0.12, at: 2.05) == .ended)
}

@Test func risingSteadyAmbientNoiseAdaptsInsteadOfHoldingToMaxDuration() {
  var vad = SpeechActivity(pause: 1.3, patience: 8, maxDuration: 25)

  // Start quiet, then steady 0.14 HVAC kicks in.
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
