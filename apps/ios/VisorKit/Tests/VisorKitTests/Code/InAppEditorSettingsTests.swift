import Foundation
import Testing

@testable import VisorKit

@Suite("In-app editor settings")
struct InAppEditorSettingsTests {
  @Test("indent width accepts only values within the shared bounds")
  func acceptsIndentWidthBoundaries() {
    #expect(InAppEditorSettings.acceptsIndentWidth(1))
    #expect(InAppEditorSettings.acceptsIndentWidth(InAppEditorSettings.maxIndentWidth))
    #expect(!InAppEditorSettings.acceptsIndentWidth(0))
    #expect(!InAppEditorSettings.acceptsIndentWidth(InAppEditorSettings.maxIndentWidth + 1))
  }

  @Test("the server keeps every setting but the languages a device has opened")
  func savedRoundTrip() throws {
    var settings = InAppEditorSettings.defaults
    settings.inApp = true
    settings.autosave = .delay
    settings.languages["TypeScript"] = LanguageSetting(width: 2, tabs: false, wrap: true, format: false)
    settings.languagesSeen = ["TypeScript"]

    let saved = settings.saved
    let read = InAppEditorSettings(saved: saved)

    #expect(saved["languagesSeen"] == nil)
    #expect(saved["inApp"]?.bool == true)
    #expect(read.inApp)
    #expect(read.autosave == .delay)
    #expect(read.languages["TypeScript"] == LanguageSetting(width: 2, tabs: false, wrap: true, format: false))
    #expect(read.languagesSeen.isEmpty)
  }

  @Test("settings the server lacks keep their defaults")
  func partialSaved() {
    let read = InAppEditorSettings(saved: .object(["inApp": .bool(true)]))

    #expect(read.inApp)
    #expect(read.formatOnSave == InAppEditorSettings.defaults.formatOnSave)
    #expect(InAppEditorSettings(saved: nil) == .defaults)
  }
}
