import Foundation
import Testing

@testable import VisorKit

@Test func aPauseAfterWordsEndsTheTurn() {
  let turn = VoiceTurn.conversation

  #expect(turn.outcome(heard: "what needs me", sinceWords: 0.4, listening: 3) == .waiting)
  #expect(turn.outcome(heard: "what needs me", sinceWords: 1.5, listening: 3) == .said)
}

@Test func nothingSaidRunsOutOfPatienceButWordsDont() {
  #expect(VoiceTurn.question.outcome(heard: "", sinceWords: 99, listening: 7) == .waiting)
  #expect(VoiceTurn.question.outcome(heard: "", sinceWords: 99, listening: 9) == .quiet)
  #expect(VoiceTurn.conversation.outcome(heard: "hi", sinceWords: 0.2, listening: 60) == .waiting)
}

@Test func dictationWaitsForWordsForever() {
  #expect(VoiceTurn.dictation.outcome(heard: "", sinceWords: 999, listening: 999) == .waiting)
  #expect(VoiceTurn.dictation.outcome(heard: "ls", sinceWords: 1.4, listening: 5) == .waiting)
  #expect(VoiceTurn.dictation.outcome(heard: "ls", sinceWords: 1.7, listening: 5) == .said)
}

@Test func dictatedWordsJoinWhatWasTyped() {
  #expect(VoiceTurn.typing("run the tests", after: "") == "run the tests")
  #expect(VoiceTurn.typing("run the tests", after: "Please") == "Please run the tests")
  #expect(VoiceTurn.typing("run the tests", after: "Please ") == "Please run the tests")
  #expect(VoiceTurn.typing("run the tests", after: "Notes:\n") == "Notes:\nrun the tests")
}

@Test func theMicsLevelPushesOutTheOldest() {
  let pushed = VoiceLevels.pushing(0.9, onto: [0.1, 0.2, 0.3])

  #expect(pushed == [0.2, 0.3, 0.9])
  #expect(VoiceLevels.pushing(0, onto: [0.1]) == [0.08])
}

@Test func aPulseStaysWithinItsBars() {
  let bars: [Float] = [1, 0.5, 0.2]

  for at in stride(from: 0.0, to: 2, by: 0.1) {
    for (pulsed, bar) in zip(VoiceLevels.pulse(bars, at: at), bars) {
      #expect(pulsed >= bar * 0.6 - 0.0001 && pulsed <= bar + 0.0001)
    }
  }
}

@Test func visorsOwnReplyMisheardIsAnEcho() {
  let reply = "The office lights are on, and both entities report on."

  #expect(VoiceTurn.isEcho("Their office lights are on, and both entities report on.", of: reply))
  #expect(VoiceTurn.isEcho("Both entities report on", of: reply))
  #expect(!VoiceTurn.isEcho("Can you go ahead and turn them off?", of: reply))
  #expect(!VoiceTurn.isEcho("on", of: reply))
  #expect(!VoiceTurn.isEcho("lights on", of: ""))
}
