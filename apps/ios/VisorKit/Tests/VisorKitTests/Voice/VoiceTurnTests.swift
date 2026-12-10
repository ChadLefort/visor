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

private struct DictationFixtures: Decodable {
  struct Join: Decodable {
    let name: String
    let typed: String
    let heard: String
    let joined: String
  }

  struct Resolve: Decodable {
    let name: String
    let preferred: String
    let installed: [String]
    let model: String?
  }

  let joins: [Join]
  let resolves: [Resolve]
}

private func dictationFixtures() throws -> DictationFixtures {
  try sharedFixture("packages/shared/src/speech/dictation.fixtures.json")
}

@Test func dictatedWordsJoinWhatWasTyped() throws {
  for item in try dictationFixtures().joins {
    #expect(VoiceTurn.typing(item.heard, after: item.typed) == item.joined, "\(item.name)")
  }
}

@Test func dictationUsesAnInstalledModel() throws {
  for item in try dictationFixtures().resolves {
    let model = WhisperModel.resolve(preferred: item.preferred, installed: Set(item.installed))

    #expect(model?.id == item.model, "\(item.name)")
  }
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
