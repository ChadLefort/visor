import Foundation

public struct KeyChord: Hashable, Decodable, Sendable {
  public let mod: Bool
  public let ctrl: Bool
  public let alt: Bool
  public let shift: Bool
  public let key: String

  private static let named = Set(
    [
      "Enter", "Escape", "Tab", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home",
      "End", "PageUp", "PageDown",
    ] + (1...12).map { "F\($0)" })

  static let spelled = ["Space": " ", "Plus": "+"]

  private static let macSymbols = [
    "Enter": "↵", "Escape": "Esc", "Tab": "⇥", "Backspace": "⌫", "Delete": "⌦", "ArrowUp": "↑", "ArrowDown": "↓",
    "ArrowLeft": "←", "ArrowRight": "→", " ": "Space",
  ]

  public init(mod: Bool = false, ctrl: Bool = false, alt: Bool = false, shift: Bool = false, key: String) {
    self.mod = mod
    self.ctrl = ctrl
    self.alt = alt
    self.shift = shift
    self.key = key
  }

  init?(_ text: String) {
    var parts = text.split(separator: "+", omittingEmptySubsequences: false).map(String.init)
    let name = parts.removeLast()
    let key = Self.spelled[name] ?? name

    guard
      Self.named.contains(key) || (key.count == 1 && (key == " " || key.trimmingCharacters(in: .whitespaces) == key))
    else { return nil }

    var flags: Set<String> = []

    for part in parts {
      guard ["Mod", "Ctrl", "Alt", "Shift"].contains(part), flags.insert(part).inserted else { return nil }
    }

    self.init(
      mod: flags.contains("Mod"), ctrl: flags.contains("Ctrl"), alt: flags.contains("Alt"),
      shift: flags.contains("Shift"), key: key)

    guard key.count == 1 else { return }

    if held { if key != key.lowercased() { return nil } } else if shift { return nil }
  }

  public var held: Bool { mod || ctrl || alt }

  public var macLabel: String {
    let letter = held ? key.uppercased() : key

    return (ctrl ? "⌃" : "") + (alt ? "⌥" : "") + (shift ? "⇧" : "") + (mod ? "⌘" : "")
      + (Self.macSymbols[key] ?? letter)
  }
}

public struct KeyAction: Decodable, Sendable, Identifiable {
  public let id: String
  public let group: String
  public let label: String
  let keys: [String]
  let macLabels: [String]
  public let page: String?
  public let chain: String?
  public let runs: String?
  public let look: KeyLook?
  public let chainLook: KeyLook?
  public let view: String?
  /// "app" when the app answers the key even inside the Code editor it hosts, from `hostedEditorOwner`.
  public let hosted: String

  public var appOwnsInEditor: Bool { hosted == "app" }
}

public struct KeyGroup: Decodable, Sendable, Identifiable {
  public let id: String
  public let label: String
}

struct KeysContract: Decodable, Sendable {
  let groups: [KeyGroup]
  let actions: [KeyAction]
  let instanceSwitchLimit: Int
}

public struct KeyMap: Equatable, Sendable {
  public static var actions: [KeyAction] { Contract.shared.keys.actions }
  public static var groups: [KeyGroup] { Contract.shared.keys.groups }
  public static var instanceSwitchLimit: Int { Contract.shared.keys.instanceSwitchLimit }

  private static let defaults = Dictionary(
    actions.map { ($0.id, $0.keys.compactMap(sequence)) }, uniquingKeysWith: { first, _ in first })

  private let saved: [String: [[KeyChord]]]

  public init(saved: [String: [String]] = [:]) {
    self.saved = saved.compactMapValues { texts in
      let sequences = texts.compactMap(Self.sequence)

      return sequences.count == texts.count ? sequences : nil
    }
  }

  public static func action(_ id: String) -> KeyAction? { actions.first { $0.id == id } }

  public func sequences(_ id: String) -> [[KeyChord]] {
    saved[id] ?? Self.defaults[id] ?? []
  }

  public func saves(on chord: KeyChord) -> Bool { sequences("edit.save").contains([chord]) }

  public func labels(_ id: String) -> [String] {
    sequences(id).map { $0.map(\.macLabel).joined(separator: " ") }
  }

  public func titled(_ label: String, _ id: String) -> String {
    labels(id).first.map { "\(label) (\($0))" } ?? label
  }

  public static func sequence(_ text: String) -> [KeyChord]? {
    let chords = text.split(separator: " ", omittingEmptySubsequences: false).map { KeyChord(String($0)) }

    guard chords.count <= Contract.shared.keyRules.maxChords, !chords.contains(nil) else { return nil }

    return chords.compactMap(\.self)
  }
}

public struct KeyPreferences: Equatable, Sendable {
  public let keys: KeyMap
  public let vim: Bool

  public init(keys: KeyMap = KeyMap(), vim: Bool = false) {
    self.keys = keys
    self.vim = vim
  }

  init(saved bindings: [String: JSONValue], vim: Bool) {
    keys = KeyMap(saved: bindings.compactMapValues { $0.array?.compactMap(\.string) })
    self.vim = vim
  }
}

extension VisorClient {
  public func saveVim(_ enabled: Bool) async throws -> Bool {
    struct Saved: Decodable { let enabled: Bool }

    let saved: Saved = try await post("/api/vim", ["enabled": enabled])

    return saved.enabled
  }
}
