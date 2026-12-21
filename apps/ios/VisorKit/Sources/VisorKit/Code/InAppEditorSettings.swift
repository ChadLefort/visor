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

  // oxlint-disable-next-line visor/comments -- the languages a device opened stay on it, so opening a file saves nothing
  /// The settings the server keeps under `editor`, over the defaults; the languages a device has opened stay on it.
  public init(saved: JSONValue?) {
    var merged = (try? JSONValue.parse(JSONEncoder().encode(Self.defaults)))?.object ?? [:]

    for (key, value) in saved?.object ?? [:] where key != "languagesSeen" { merged[key] = value }

    self = (try? JSONValue.object(merged).decode(Self.self)) ?? .defaults
  }

  /// What the server keeps under `editor`: every setting but the languages this device has opened.
  public var saved: JSONValue {
    var object = (try? JSONValue.parse(JSONEncoder().encode(self)))?.object ?? [:]

    object["languagesSeen"] = nil

    return .object(object)
  }
}

struct EditorSettingsRules: Decodable, Sendable {
  let storageKey: String
  let defaults: InAppEditorSettings
  let autosaveModes: [ContractChoice]
  let maxIndentWidth: Int
  let usualLanguages: [String]
}
