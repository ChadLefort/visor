import Foundation
import Testing

@testable import VisorKit

@Suite("In-app editor settings")
struct InAppEditorSettingsTests {
  @Test("defaults and limits come from the shared contract")
  func contractDefaultsAndLimits() {
    let defaults = InAppEditorSettings.defaults

    #expect(defaults.inApp == false)
    #expect(defaults.formatOnSave == true)
    #expect(defaults.autosave == .off)
    #expect(defaults.copilot == true)
    #expect(defaults.wordWrap == false)
    #expect(defaults.relativeNumbers == false)
    #expect(defaults.indentGuides == true)
    #expect(defaults.breadcrumbs == true)
    #expect(InAppEditorSettings.storageKey == "visor:editor:settings")
    #expect(InAppEditorSettings.maxIndentWidth == 16)
    #expect(InAppEditorSettings.acceptsIndentWidth(1))
    #expect(InAppEditorSettings.acceptsIndentWidth(16))
    #expect(!InAppEditorSettings.acceptsIndentWidth(0))
    #expect(!InAppEditorSettings.acceptsIndentWidth(17))
    #expect(InAppEditorSettings.usualLanguages.contains("TypeScript"))
    #expect(AutosaveMode.delay.label == "After a second")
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
