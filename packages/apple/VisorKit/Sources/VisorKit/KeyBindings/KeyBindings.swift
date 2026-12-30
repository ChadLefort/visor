import Foundation

struct KeyRules: Decodable, Sendable {
  let kinds: [String: String]
  let maxChords: Int
  let maxKeysPerAction: Int
  let sequenceMs: Int
  let reserved: Set<String>
  let menuKeys: Set<String>
  let editing: Set<String>
  let ownPlainKey: [String: String]
  let groupLooks: [String: KeyGroupLook]
  let codeTerminalActions: Set<String>
}

public struct KeyGroupLook: Decodable, Sendable {
  let icon: String

  public var systemImage: String { Self.symbols[icon] ?? "keyboard" }

  private static let symbols = [
    "LayoutGrid": "square.grid.2x2", "SquareTerminal": "apple.terminal", "Compass": "safari",
    "Keyboard": "keyboard", "ArrowUpDown": "arrow.up.arrow.down", "Search": "magnifyingglass",
    "PenLine": "pencil.line", "MoveHorizontal": "arrow.left.and.right", "TextCursorInput": "character.cursor.ibeam",
    "Columns2": "rectangle.split.2x1",
  ]
}

public struct KeyBindings: Equatable, Sendable {
  private static var rules: KeyRules { Contract.shared.keyRules }

  public static var maxKeysPerAction: Int { rules.maxKeysPerAction }

  public static func look(_ group: KeyGroup) -> KeyGroupLook? { rules.groupLooks[group.id] }
  public static func needsCodeTerminal(_ action: KeyAction) -> Bool { rules.codeTerminalActions.contains(action.id) }
  public static var maxChords: Int { rules.maxChords }
  public static var sequenceWait: Duration { .milliseconds(rules.sequenceMs) }

  let saved: [String: JSONValue]

  init(saved: [String: JSONValue]) { self.saved = saved }

  public init(_ dashboard: Dashboard?) { self.init(saved: dashboard?.keybindings ?? [:]) }

  public func keys(_ action: KeyAction) -> [String] {
    saved[action.id]?.array?.compactMap(\.string) ?? action.keys
  }

  public func changed(_ action: KeyAction) -> Bool { saved[action.id] != nil }

  public var changedCount: Int { saved.keys.filter { KeyMap.action($0) != nil }.count }

  public func setting(_ action: KeyAction, to keys: [String]?) -> KeyBindings {
    var saved = saved

    saved[action.id] = keys.flatMap { $0 == action.keys ? nil : .array($0.map(JSONValue.string)) }

    return KeyBindings(saved: saved)
  }

  public var reset: KeyBindings { KeyBindings(saved: saved.filter { KeyMap.action($0.key) == nil }) }

  public static func takesSequences(_ action: KeyAction) -> Bool { rules.kinds[action.group] == "plain" }

  public static func problem(_ action: KeyAction, _ text: String) -> String? {
    guard let chords = KeyMap.sequence(text), let first = chords.first else { return "That key can't be used." }

    if let reserved = reservedProblem(action, chords) ?? editingProblem(action, first) { return reserved }

    switch rules.kinds[action.group] {
    case "menu":
      let keyed = first.key.count == 1 || rules.menuKeys.contains(first.key)

      return chords.count == 1 && (first.mod || first.ctrl || (!first.held && ownPlainKey(action, first))) && keyed
        ? nil : "Menu keys need ⌘ or Ctrl with a letter, number, symbol, arrow, Enter or Tab."
    case "typing":
      if chords.count > 1 { return "This one works while typing, so it takes one key, not two." }

      return first.held || first.key.wholeMatch(of: /F\d+/) != nil || ownPlainKey(action, first)
        ? nil : "This one works while typing, so hold ⌘, Ctrl or Alt with the key."
    default:
      // oxlint-disable-next-line visor/comments -- Vim reads leading digits as a count
      // Numbers before a motion count it, and they answer an agent's question in a conversation.
      return !first.held && first.key.wholeMatch(of: /\d/) != nil ? "Numbers are taken here." : nil
    }
  }

  public func clashes(_ action: KeyAction, _ text: String) -> [KeyAction] {
    let chords = Self.presses(text)

    return KeyMap.actions.filter { other in
      guard other.id != action.id, other.group == action.group else { return false }

      if let page = action.page, let theirs = other.page, page != theirs { return false }

      return keys(other).contains { key in
        let split = Self.presses(key)

        return split.starts(with: chords) || chords.starts(with: split)
      }
    }
  }

  public var clashLabels: [String: [String]] {
    var byStart: [String: [(action: KeyAction, key: String)]] = [:]

    for action in KeyMap.actions {
      for key in keys(action) { byStart[Self.presses(key)[0], default: []].append((action, key)) }
    }

    var labels: [String: [String]] = [:]

    for users in byStart.values where users.count > 1 {
      for (action, key) in users {
        for other in clashes(action, key) where !(labels[action.id] ?? []).contains(other.label) {
          labels[action.id, default: []].append(other.label)
        }
      }
    }

    return labels
  }

  private static func presses(_ text: String) -> [String] {
    text.split(separator: " ", omittingEmptySubsequences: false).map(String.init)
  }

  private static func ownPlainKey(_ action: KeyAction, _ chord: KeyChord) -> Bool {
    rules.ownPlainKey[action.id] == chord.key
  }

  private static func reservedProblem(_ action: KeyAction, _ chords: [KeyChord]) -> String? {
    chords.contains { !$0.held && rules.reserved.contains($0.key) && !ownPlainKey(action, $0) }
      ? "Enter, Esc, Tab, Backspace and Delete stay as they are; hold ⌘, Ctrl or Alt with them." : nil
  }

  // oxlint-disable-next-line visor/comments -- off macOS Ctrl is the text-editing modifier, and Ctrl+C interrupts shells
  /// Off macOS Ctrl is what edits while typing. Ctrl+C still closes a picker or stops a shell command.
  private static func editingProblem(_ action: KeyAction, _ first: KeyChord) -> String? {
    guard !first.alt, !first.shift, rules.editing.contains(first.key) else { return nil }

    if action.id == "edit.stop-command", first.ctrl, !first.mod, first.key == "c" { return nil }

    let ctrlEdits = first.ctrl && (action.group == "app" || action.group == "editing")

    return (first.mod && !first.ctrl) || ctrlEdits ? "Copy, paste, cut, select all and undo keep their keys." : nil
  }
}

extension KeyChord {
  public var text: String {
    let name = Self.spelled.first { $0.value == key }?.key ?? key

    let flags: [String?] = [mod ? "Mod" : nil, ctrl ? "Ctrl" : nil, alt ? "Alt" : nil, shift ? "Shift" : nil]

    return (flags.compactMap(\.self) + [name]).joined(separator: "+")
  }
}

extension KeyAction {
  public static func label(_ text: String) -> String {
    KeyMap.sequence(text)?.map(\.macLabel).joined(separator: " ") ?? text
  }
}

extension VisorClient {
  public func saveKeybindings(_ bindings: KeyBindings) async throws -> KeyBindings {
    KeyBindings(saved: try await post("/api/keybindings", ["bindings": JSONValue.object(bindings.saved)]))
  }
}
