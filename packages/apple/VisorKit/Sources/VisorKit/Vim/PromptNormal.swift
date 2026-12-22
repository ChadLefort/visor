import Foundation

struct PromptNormal {
  let state: PromptState
  let kind: PromptKind

  private var keys: PromptKeyNames { PromptVim.keys }
  private var line: PromptLine { PromptLine(state.text) }
  private var quiet: Bool { state.pending.isEmpty }
  private var counting: Bool { quiet || PromptCommand.isDigits(state.pending) }

  private func resultMove(_ key: String) -> PromptAction.Move? {
    switch key {
    case "j", keys.down: .down
    case "k", keys.up: .up
    case "G": .last
    default: nil
    }
  }

  func press(_ key: String) -> PromptKeyResult {
    let typed = state.pending + key
    let command = PromptCommand(typed, operations: Set("dc".utf16))
    let rest = command.rest

    if command.operation == nil, let result = kind == .picker ? pickerKey(key, command.count) : fieldKey(key) {
      return result
    }

    if key == keys.escape { return state.done() }

    if command.operation == nil && rest == "gg" {
      return kind == .picker
        ? state.done(action: .move(.first, count: command.count))
        : state.done { $0.cursor = line.firstNonBlank }
    }

    if starts(command) { return state.waiting(typed) }

    if let operation = command.operation {
      return operate(insert: operation == "c", target: rest, own: rest == operation, count: command.given)
        ?? state.done()
    }

    if let motion = line.motion(rest, from: state.cursor, count: command.given) {
      return state.done { $0.cursor = motion.to }
    }

    return run(rest, count: command.given) ?? state.done()
  }

  private func starts(_ command: PromptCommand) -> Bool {
    let rest = command.rest

    return rest.isEmpty || (command.operation == nil && rest == "g")
      || (command.operation != nil && (rest == "i" || rest == "a"))
  }

  private func pickerKey(_ key: String, _ count: Int?) -> PromptKeyResult? {
    if quiet && (key == keys.escape || key == "q") { return state.done(action: .close) }

    // oxlint-disable-next-line visor/comments -- the picker's list opens its highlighted row on Enter by itself
    // Enter goes on to the picker's list, which opens the highlighted row.
    if key == keys.enter { return passing() }

    guard let move = resultMove(key), counting else { return nil }

    return state.done(action: .move(move, count: count))
  }

  private func fieldKey(_ key: String) -> PromptKeyResult? {
    if (quiet && key == keys.escape) || key == keys.enter { return passing() }

    guard resultMove(key) != nil || key == "q", counting else { return nil }

    return state.done { if key == "G" { $0.cursor = line.firstNonBlank } }
  }

  private func passing() -> PromptKeyResult {
    let done = state.done()

    return PromptKeyResult(state: done.state, claim: false, action: nil)
  }

  private func operate(insert: Bool, target: String, own: Bool, count: Int) -> PromptKeyResult? {
    let cursor = state.cursor

    if own { return state.remove(0, line.count, insert: insert) }

    if target == "iw" || target == "aw" {
      let (from, to) = line.wordObject(at: cursor, around: target == "aw")

      return state.remove(from, to, insert: insert)
    }

    // oxlint-disable-next-line visor/comments -- Vim's cw changes to the end of the word rather than up to the next
    // cw changes to the end of the word, as Vim's does, rather than up to the next.
    let key = insert && target == "w" && line.kind(cursor) != 0 ? "e" : target

    guard let motion = line.motion(key, from: cursor, count: count) else { return nil }

    let end = motion.inclusive ? min(line.count, motion.to + 1) : motion.to

    return state.remove(min(cursor, end), max(cursor, end), insert: insert)
  }

  private func typing(at cursor: Int) -> PromptKeyResult {
    state.done {
      $0.mode = .insert
      $0.cursor = cursor
    }
  }

  private func selecting(_ mode: PromptMode) -> PromptKeyResult {
    state.done {
      $0.mode = mode
      $0.anchor = state.cursor
    }
  }

  private func run(_ key: String, count: Int) -> PromptKeyResult? {
    let cursor = state.cursor
    let end = line.count
    let ahead = min(end, line.after(cursor, count))

    switch key {
    case "i": return state.done { $0.mode = .insert }
    case "a": return typing(at: min(end, cursor + 1))
    case "I": return typing(at: 0)
    case "A": return typing(at: end)
    case "x": return state.remove(cursor, ahead, insert: false)
    case "X": return state.remove(max(0, cursor - count), cursor, insert: false)
    case "s": return state.remove(cursor, ahead, insert: true)
    case "S": return state.remove(0, end, insert: true)
    case "D": return state.remove(cursor, end, insert: false)
    case "C": return state.remove(cursor, end, insert: true)
    case "v": return selecting(.visual)
    case "V": return selecting(.visualLine)
    case "u": return state.done(action: .undo)
    case keys.redo: return state.done(action: .redo)
    default: return nil
    }
  }
}
