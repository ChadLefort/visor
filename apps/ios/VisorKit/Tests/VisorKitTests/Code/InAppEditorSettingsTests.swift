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

  @Test("patch JSON encodes user-controlled keys and language overrides")
  func patchJSONEncoding() throws {
    var settings = InAppEditorSettings.defaults
    settings.inApp = true
    settings.autosave = .delay
    settings.wordWrap = true
    settings.languages["TypeScript"] = LanguageSetting(width: 2, tabs: false, wrap: true, format: false)

    let data = try #require(settings.patchJSON().data(using: .utf8))
    let object = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

    #expect(object["inApp"] as? Bool == true)
    #expect(object["autosave"] as? String == "delay")
    #expect(object["wordWrap"] as? Bool == true)
    #expect(object["symbolMap"] == nil)
    #expect(object["languagesSeen"] == nil)

    let languages = try #require(object["languages"] as? [String: [String: Any]])
    let ts = try #require(languages["TypeScript"])

    #expect(ts["width"] as? Int == 2)
    #expect(ts["tabs"] as? Bool == false)
    #expect(ts["wrap"] as? Bool == true)
    #expect(ts["format"] as? Bool == false)
  }
}
