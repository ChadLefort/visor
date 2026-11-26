import Testing
import VisorKit

@Test func resolvesPreferredOrFirstInstalledWhisperModel() {
  #expect(WhisperModel.resolve(preferred: "base.en", installed: []) == nil)
  #expect(WhisperModel.resolve(preferred: "base.en", installed: ["base.en", "tiny.en"])?.id == "base.en")
  #expect(WhisperModel.resolve(preferred: "small.en", installed: ["tiny.en", "base"])?.id == "tiny.en")
}

@Test func englishModelsPassEnglishLanguageAndMultilingualAutoDetect() {
  for model in WhisperModel.models(in: .englishOnly) {
    #expect(model.language == "en")
    #expect(model.downloadURL != nil)
  }

  for model in WhisperModel.models(in: .multilingual) {
    #expect(model.language == nil)
    #expect(model.downloadURL != nil)
  }
}

@Test func whisperModelsPinCommitRevisionAndSha256() {
  let hex = Set("0123456789abcdef")

  #expect(WhisperModel.revision.count == 40)
  #expect(WhisperModel.revision.allSatisfy(hex.contains))

  var seen: Set<String> = []

  for model in WhisperModel.all {
    #expect(model.sha256.count == 64)
    #expect(model.sha256.allSatisfy(hex.contains))
    #expect(seen.insert(model.sha256).inserted)

    let url = model.downloadURL?.absoluteString ?? ""

    #expect(!url.contains("/resolve/main/"))
    #expect(url.hasSuffix("/resolve/\(WhisperModel.revision)/\(model.filename)"))
  }
}
