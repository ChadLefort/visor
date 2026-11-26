import Testing
import WhisperCore

@Test func cleansWhisperNonSpeechMarkers() {
  #expect(WhisperRunner.clean(" [BLANK_AUDIO] ") == "")
  #expect(WhisperRunner.clean("  Hello world.  [Music]  How are you? (cough) ") == "Hello world. How are you?")
  #expect(WhisperRunner.clean("This is a test.") == "This is a test.")
}
