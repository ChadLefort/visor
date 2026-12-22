import Foundation
import Testing

@testable import VisorKit

@Test func readsWhatTheServerSpeaksAndHearsWith() throws {
  let json = """
    {"folder":"/speech","hearing":false,"speaking":true,"voice":"glados",
     "voices":[{"id":"glados","name":"GLaDOS","description":"Dry","sample":"Hello","installed":false}],
     "dictation":{"model":"base.en","installed":["tiny.en"],"installing":["base.en"],"state":"downloading"},
     "missing":["ffmpeg (brew install ffmpeg)"]}
    """
  let status = try JSONDecoder().decode(SpeechStatus.self, from: Data(json.utf8))
  let voice = try #require(status.voices.first)

  #expect(status.dictation.state(of: "tiny.en") == .downloaded)
  #expect(status.dictation.state(of: "base.en") == .downloading)
  #expect(status.dictation.state(of: "small.en") == .missing)
  #expect(SpeechWords.shared.download(voice).hasSuffix("GLaDOS"))
  #expect(!SpeechWords.shared.model(.missing).isEmpty)
}
