import Foundation

public enum PromptMode: String, CaseIterable, Sendable {
  case insert, normal, visual
  case visualLine = "visual-line"

  public var isVisual: Bool { self == .visual || self == .visualLine }

  public var label: String { VimRules.shared.modeLabels[rawValue] ?? rawValue.uppercased() }
}

public enum PromptKind: Sendable {
  case picker, field
}

// oxlint-disable-next-line visor/comments -- the web's input counts its selection in UTF-16 units
// The cursor and anchor count UTF-16 units, as the web's do.
public struct PromptState: Sendable, Equatable {
  public var text: String
  public var cursor: Int
  public var mode: PromptMode
  public var pending: String
  public var anchor: Int?

  public init(text: String, cursor: Int, mode: PromptMode, pending: String = "", anchor: Int? = nil) {
    self.text = text
    self.cursor = cursor
    self.mode = mode
    self.pending = pending
    self.anchor = anchor
  }
}

public enum PromptAction: Sendable, Equatable {
  public enum Move: String, Sendable {
    case down, up, first, last
  }

  case move(Move, count: Int?)
  case close
  case undo
  case redo
  case yank(String)
}

public struct PromptKeyResult: Sendable, Equatable {
  public let state: PromptState
  public let claim: Bool
  public let action: PromptAction?
}

public struct PromptSelection: Sendable, Equatable {
  public let from: Int
  public let to: Int
  public let backward: Bool
}

public enum PromptVim {
  public static func press(_ key: String, on state: PromptState, kind: PromptKind = .picker) -> PromptKeyResult? {
    if state.mode == .normal { return PromptNormal(state: state, kind: kind).press(key) }

    if state.mode.isVisual { return PromptVisual(state: state).press(key) }

    guard leavesInsert(key) else { return nil }

    return state.done {
      $0.mode = .normal
      $0.cursor -= 1
    }
  }

  public static func selection(of state: PromptState) -> PromptSelection {
    let line = PromptLine(state.text)

    if state.mode.isVisual {
      let (from, to) = line.selected(state)

      return PromptSelection(from: from, to: to, backward: state.cursor < (state.anchor ?? state.cursor))
    }

    let block = state.mode == .normal && state.cursor < line.count

    return PromptSelection(from: state.cursor, to: block ? state.cursor + 1 : state.cursor, backward: false)
  }

  public static var keyNames: PromptKeyNames { VimRules.shared.keys }

  static var keys: PromptKeyNames { VimRules.shared.keys }

  static func leavesInsert(_ key: String) -> Bool { key == keys.escape || key == keys.leave }
}

extension PromptState {
  func done(action: PromptAction? = nil, _ change: (inout PromptState) -> Void = { _ in }) -> PromptKeyResult {
    var next = self

    next.pending = ""
    change(&next)

    if next.mode != .insert { next.cursor = max(0, min(next.cursor, next.text.utf16.count - 1)) }

    return PromptKeyResult(state: next, claim: true, action: action)
  }

  func waiting(_ typed: String) -> PromptKeyResult {
    var next = self

    next.pending = typed

    return PromptKeyResult(state: next, claim: true, action: nil)
  }

  func remove(_ from: Int, _ to: Int, insert: Bool) -> PromptKeyResult {
    let line = PromptLine(text)

    return done {
      $0.text = line.removing(from, to)
      $0.cursor = from
      $0.mode = insert ? .insert : .normal
    }
  }
}
