import Foundation

public enum AutosaveMode: String, Codable, CaseIterable, Identifiable, Sendable, Hashable {
  case off, delay, leave

  public var id: String { rawValue }

  public var label: String {
    Contract.shared.editorSettings.autosaveModes.first { $0.id == rawValue }?.label ?? rawValue
  }
}

public struct LanguageSetting: Codable, Equatable, Hashable, Sendable {
  public var width: Int?
  public var tabs: Bool?
  public var wrap: Bool?
  public var format: Bool?

  public init(width: Int? = nil, tabs: Bool? = nil, wrap: Bool? = nil, format: Bool? = nil) {
    self.width = width
    self.tabs = tabs
    self.wrap = wrap
    self.format = format
  }
}

public struct InAppEditorSettings: Codable, Equatable, Sendable {
  public var wordWrap: Bool
  public var relativeNumbers: Bool
  public var indentGuides: Bool
  public var breadcrumbs: Bool
  public var symbolMap: Bool
  public var inApp: Bool
  public var formatOnSave: Bool
  public var autosave: AutosaveMode
  public var inlayHints: Bool
  public var copilot: Bool
  public var languages: [String: LanguageSetting]
  public var languagesSeen: [String]

  public static var defaults: InAppEditorSettings { Contract.shared.editorSettings.defaults }
  public static var storageKey: String { Contract.shared.editorSettings.storageKey }
  public static var maxIndentWidth: Int { Contract.shared.editorSettings.maxIndentWidth }
  public static var usualLanguages: [String] { Contract.shared.editorSettings.usualLanguages }

  public static func acceptsIndentWidth(_ value: Int) -> Bool {
    value >= 1 && value <= maxIndentWidth
  }

  public init(
    wordWrap: Bool,
    relativeNumbers: Bool,
    indentGuides: Bool,
    breadcrumbs: Bool,
    symbolMap: Bool,
    inApp: Bool,
    formatOnSave: Bool,
    autosave: AutosaveMode,
    inlayHints: Bool,
    copilot: Bool,
    languages: [String: LanguageSetting],
    languagesSeen: [String]
  ) {
    self.wordWrap = wordWrap
    self.relativeNumbers = relativeNumbers
    self.indentGuides = indentGuides
    self.breadcrumbs = breadcrumbs
    self.symbolMap = symbolMap
    self.inApp = inApp
    self.formatOnSave = formatOnSave
    self.autosave = autosave
    self.inlayHints = inlayHints
    self.copilot = copilot
    self.languages = languages
    self.languagesSeen = languagesSeen
  }

  /// Fields controlled from Settings > Editor, merged into the web store so web-only fields
  /// (`symbolMap`, `inlayHints`, `languagesSeen`) stay intact.
  public struct Patch: Encodable, Sendable {
    public let wordWrap: Bool
    public let relativeNumbers: Bool
    public let indentGuides: Bool
    public let breadcrumbs: Bool
    public let inApp: Bool
    public let formatOnSave: Bool
    public let autosave: AutosaveMode
    public let copilot: Bool
    public let languages: [String: LanguageSetting]
  }

  public var patch: Patch {
    Patch(
      wordWrap: wordWrap,
      relativeNumbers: relativeNumbers,
      indentGuides: indentGuides,
      breadcrumbs: breadcrumbs,
      inApp: inApp,
      formatOnSave: formatOnSave,
      autosave: autosave,
      copilot: copilot,
      languages: languages
    )
  }

  public func patchJSON() -> String {
    guard let data = try? JSONEncoder().encode(patch), let text = String(data: data, encoding: .utf8) else {
      return "{}"
    }

    return text
  }
}

struct EditorSettingsRules: Decodable, Sendable {
  let storageKey: String
  let defaults: InAppEditorSettings
  let autosaveModes: [ContractChoice]
  let maxIndentWidth: Int
  let usualLanguages: [String]
}
