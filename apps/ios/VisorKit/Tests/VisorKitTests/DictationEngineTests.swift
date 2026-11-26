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
