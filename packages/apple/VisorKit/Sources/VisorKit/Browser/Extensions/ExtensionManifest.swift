import Foundation

public struct ExtensionManifest: Decodable, Equatable, Sendable {
  private struct Action: Decodable, Equatable {
    let popup: String?
    let icon: Icons?

    enum CodingKeys: String, CodingKey {
      case popup = "default_popup"
      case icon = "default_icon"
    }
  }

  private struct Command: Decodable, Equatable {
    struct Keys: Decodable, Equatable {
      let mac: String?
      let `default`: String?
    }

    let suggested: Keys?
    let description: String?

    enum CodingKeys: String, CodingKey {
      case suggested = "suggested_key"
      case description
    }

    init(from decoder: any Decoder) throws {
      let container = try decoder.container(keyedBy: CodingKeys.self)

      description = try container.decodeIfPresent(String.self, forKey: .description)

      if let one = try? container.decodeIfPresent(String.self, forKey: .suggested) {
        suggested = Keys(mac: nil, default: one)
      } else {
        suggested = try container.decodeIfPresent(Keys.self, forKey: .suggested)
      }
    }
  }

  private struct Script: Decodable, Equatable { let matches: [String]? }

  private enum Icons: Decodable, Equatable {
    case one(String)
    case sizes([String: String])

    init(from decoder: any Decoder) throws {
      let container = try decoder.singleValueContainer()

      if let path = try? container.decode(String.self) {
        self = .one(path)
      } else {
        self = .sizes(try container.decode([String: String].self))
      }
    }

    var largest: String? {
      switch self {
      case .one(let path): path
      case .sizes(let paths): paths.max { (Int($0.key) ?? 0) < (Int($1.key) ?? 0) }?.value
      }
    }
  }

  let name: String
  let language: String?
  public let version: String
  private let permissions: [JSONValue]?
  private let hosts: [String]?
  private let scripts: [Script]?
  private let panel: JSONValue?
  private let replaced: [String: JSONValue]?
  private let omnibox: JSONValue?
  private let theme: JSONValue?
  private let action: Action?
  private let icons: Icons?
  private let commands: [String: Command]?
  private let background: JSONValue?
  private let resources: JSONValue?

  enum CodingKeys: String, CodingKey {
    case name, version, permissions, omnibox, theme, action, icons, commands, background
    case language = "default_locale"
    case hosts = "host_permissions"
    case scripts = "content_scripts"
    case panel = "side_panel"
    case replaced = "chrome_url_overrides"
    case resources = "web_accessible_resources"
  }

  // oxlint-disable-next-line visor/comments -- Chromium reads manifests with a parser that takes comments
  /// Chrome allows comments in a manifest.
  public init(json: Data) throws {
    let decoder = JSONDecoder()

    decoder.allowsJSON5 = true
    self = try decoder.decode(ExtensionManifest.self, from: json)
  }

  private var granted: [String] { permissions?.compactMap(\.string) ?? [] }

  public var access: ExtensionAccess {
    ExtensionAccess(permissions: granted, sites: (hosts ?? []) + (scripts ?? []).flatMap { $0.matches ?? [] })
  }

  // oxlint-disable-next-line visor/comments -- what Chrome's activeTab permission means
  /// Whether it reads a page only after a click on its button, which Chrome calls activeTab.
  public var readsOnClick: Bool {
    granted.contains("activeTab") && !(hosts ?? []).contains { ExtensionAccess.host($0) == "*" }
  }

  public var missing: [String] {
    let pages = ["newtab": "new tab page", "bookmarks": "bookmarks page", "history": "history page"]
    let permitted = [
      "tabGroups": "tab groups", "identity": "sign-in windows", "nativeMessaging": "connection to other apps",
      "downloads": "downloads", "contextMenus": "right-click items",
    ]
    var missing: [String] = []

    if panel != nil || granted.contains("sidePanel") { missing.append("side panel") }

    missing += (replaced ?? [:]).keys.sorted().compactMap { pages[$0] }
    missing += granted.compactMap { permitted[$0] }

    if omnibox != nil { missing.append("address bar keyword") }

    if theme != nil { missing.append("theme") }

    return missing
  }

  public var hasButton: Bool { action != nil }
  public var hasWorker: Bool { background != nil }
  public var opensInPages: Bool { resources?.array?.isEmpty == false }
  public var popup: String? { action?.popup.flatMap { $0.isEmpty ? nil : $0 } }
  public var icon: String? { action?.icon?.largest ?? icons?.largest }

  public var shortcuts: [ExtensionShortcut] {
    (commands ?? [:]).sorted { $0.key < $1.key }.compactMap { name, command in
      guard let keys = command.suggested?.mac ?? command.suggested?.default, let chord = ExtensionShortcut.chord(keys)
      else { return nil }

      return ExtensionShortcut(command: name, about: command.description, chord: chord)
    }
  }
}

public struct ExtensionShortcut: Equatable, Sendable {
  public let command: String
  public let about: String?
  public let chord: KeyChord

  public var pressesButton: Bool { command == "_execute_action" }

  private static let named = [
    "Comma": ",", "Period": ".", "Up": "ArrowUp", "Down": "ArrowDown", "Left": "ArrowLeft", "Right": "ArrowRight",
    "Space": " ", "Home": "Home", "End": "End", "PageUp": "PageUp", "PageDown": "PageDown", "Delete": "Delete",
  ]

  // oxlint-disable-next-line visor/comments -- Chrome's rule for suggested_key on a Mac
  /// On a Mac, Chrome reads Ctrl as Command and MacCtrl as Control.
  static func chord(_ text: String) -> KeyChord? {
    var parts = text.split(separator: "+").map(String.init)

    guard let last = parts.popLast(), let key = named[last] ?? (last.count == 1 ? last.lowercased() : nil) else {
      return nil
    }

    let chord = KeyChord(
      mod: parts.contains("Ctrl") || parts.contains("Command"), ctrl: parts.contains("MacCtrl"),
      alt: parts.contains("Alt"), shift: parts.contains("Shift"), key: key)

    return chord.held ? chord : nil
  }
}
