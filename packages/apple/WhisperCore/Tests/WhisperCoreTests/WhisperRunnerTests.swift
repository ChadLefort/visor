import Foundation
import Testing
import WhisperCore

private struct CleanFixtures: Decodable {
  struct Case: Decodable {
    let name: String
    let raw: String
    let clean: String
  }

  let cleans: [Case]
}

@Test func cleansWhisperNonSpeechMarkers() throws {
  let root = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "../../../../..").standardized
  let data = try Data(contentsOf: root.appending(path: "packages/shared/src/speech/dictation.fixtures.json"))

  for item in try JSONDecoder().decode(CleanFixtures.self, from: data).cleans {
    #expect(WhisperRunner.clean(item.raw) == item.clean, "\(item.name)")
  }
}

@Test func resolvesNilLanguageToAutoDetect() {
  #expect(WhisperRunner.resolvedLanguage(nil) == "auto")
  #expect(WhisperRunner.resolvedLanguage("") == "auto")
  #expect(WhisperRunner.resolvedLanguage("en") == "en")
  #expect(WhisperRunner.resolvedLanguage("fr") == "fr")
}

@Test func returnsEmptyStringForEmptySamples() async throws {
  let runner = WhisperRunner()

  #expect(
    try await runner.transcribe(samples: [], modelPath: "/nonexistent/ggml-model.bin", language: "en", onGPU: false)
      == "")
}

@Test func throwsLoadFailedForMissingModelPath() async {
  let runner = WhisperRunner()

  await #expect(throws: WhisperRunner.Failure.loadFailed) {
    _ = try await runner.transcribe(
      samples: [0.1, -0.1, 0.2], modelPath: "/nonexistent/ggml-model.bin", language: "en", onGPU: false)
  }
}
