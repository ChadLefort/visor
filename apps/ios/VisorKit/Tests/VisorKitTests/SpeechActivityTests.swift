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
