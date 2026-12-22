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

    enum CodingKeys: String, CodingKey { case suggested = "suggested_key" }

    init(from decoder: any Decoder) throws {
      let container = try decoder.container(keyedBy: CodingKeys.self)

      if let one = try? container.decodeIfPresent(String.self, forKey: .suggested) {
        suggested = Keys(mac: nil, default: one)
      } else {
        suggested = try container.decodeIfPresent(Keys.self, forKey: .suggested)
      }
    }
  }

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

  private let action: Action?
  private let icons: Icons?
  private let commands: [String: Command]?
  private let background: JSONValue?
  private let resources: JSONValue?

  enum CodingKeys: String, CodingKey {
    case action, icons, commands, background
    case resources = "web_accessible_resources"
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

      return ExtensionShortcut(command: name, chord: chord)
    }
  }
}

public struct ExtensionShortcut: Equatable, Sendable {
  public let command: String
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
