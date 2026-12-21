import Foundation

public struct MultilineVimMemory: Equatable, Sendable {
  public struct Find: Equatable, Sendable {
    public let target: UInt16
    public let forward: Bool
    public let till: Bool
  }

  public var register = ""
  public var registerLinewise = false
  public var lastFind: Find?
  public var desiredColumn: Int?
  public var lastEditKeys: [String] = []
  public var lastInsertedText = ""

  public init() {}
}

public enum MultilineVim {
  public static func press(
    _ key: String, on state: PromptState, memory: inout MultilineVimMemory
  ) -> PromptKeyResult? {
    if state.mode == .normal { return pressNormal(key, on: state, memory: &memory) }

    if state.mode.isVisual { return pressVisual(key, on: state, memory: &memory) }

    return nil
  }

  public static func selection(of state: PromptState) -> PromptSelection {
    let buffer = MultilineVimBuffer(state.text)

    if state.mode.isVisual {
      let anchor = state.anchor ?? state.cursor

      if state.mode == .visualLine {
        guard buffer.count > 0 else { return PromptSelection(from: 0, to: 0, backward: false) }

        let low = min(max(min(anchor, state.cursor), 0), buffer.count - 1)
        let high = min(max(max(anchor, state.cursor), 0), buffer.count - 1)
        let first = buffer.lineBounds(at: low).start
        let last = buffer.lineBounds(at: high).end

        return PromptSelection(from: first, to: last, backward: state.cursor < anchor)
      }

      let range = buffer.visualRange(anchor: anchor, cursor: state.cursor, linewise: false)

      return PromptSelection(from: range.from, to: range.to, backward: state.cursor < anchor)
    }

    let block = state.mode == .normal && state.cursor < buffer.count

    return PromptSelection(from: state.cursor, to: block ? state.cursor + 1 : state.cursor, backward: false)
  }

  public static func insertedText(from start: String, at cursor: Int, to end: String) -> String? {
    let startUnits = Array(start.utf16)
    let endUnits = Array(end.utf16)
    let delta = endUnits.count - startUnits.count

    guard delta >= 0, cursor >= 0, cursor <= startUnits.count else { return nil }

    let tailLength = startUnits.count - cursor

    guard endUnits.prefix(cursor).elementsEqual(startUnits.prefix(cursor)),
      endUnits.suffix(tailLength).elementsEqual(startUnits.suffix(tailLength))
    else { return nil }

    return String(decoding: endUnits[cursor..<(cursor + delta)], as: UTF16.self)
  }

  fileprivate static func pressNormal(
    _ key: String, on state: PromptState, memory: inout MultilineVimMemory
  ) -> PromptKeyResult? {
    let buffer = MultilineVimBuffer(state.text)
    let keys = PromptVim.keyNames

    if key == keys.escape, !state.pending.isEmpty {
      memory.desiredColumn = nil

      return state.done()
    }

    let typed = state.pending + key

    if typed == "." {
      return repeatLastEdit(on: state, memory: &memory)
    }

    if let parsed = parseNormal(typed) {
      if parsed.waiting { return state.waiting(typed) }

      return runNormal(parsed, typed: typed, on: state, buffer: buffer, memory: &memory)
    }

    return nil
  }

  private struct NormalCommand {
    let count: Int
    let hasCount: Bool
    let op: String?
    let rest: String
    let waiting: Bool
  }

  private static func parseNormal(_ typed: String) -> NormalCommand? {
    var index = typed.startIndex
    var outerDigits = ""

    while index < typed.endIndex, typed[index].isNumber, !outerDigits.isEmpty || typed[index] != "0" {
      outerDigits.append(typed[index])
      index = typed.index(after: index)
    }

    guard index < typed.endIndex else {
      return NormalCommand(
        count: max(1, Int(outerDigits) ?? 1), hasCount: !outerDigits.isEmpty, op: nil, rest: "", waiting: true)
    }

    let head = typed[index]
    var op: String?
    var innerDigits = ""

    if ["d", "c", "y", ">", "<"].contains(head) {
      op = String(head)
      index = typed.index(after: index)

      while index < typed.endIndex, typed[index].isNumber, !innerDigits.isEmpty || typed[index] != "0" {
        innerDigits.append(typed[index])
        index = typed.index(after: index)
      }
    }

    let rest = String(typed[index...])
    let hasCount = !outerDigits.isEmpty || !innerDigits.isEmpty
    let count = max(1, (Int(outerDigits) ?? 1) * (Int(innerDigits) ?? 1))
    let waiting = isWaiting(op: op, rest: rest)

    return NormalCommand(count: count, hasCount: hasCount, op: op, rest: rest, waiting: waiting)
  }

  private static func isWaiting(op: String?, rest: String) -> Bool {
    if rest.isEmpty { return op != nil }

    if let op {
      if op == ">" || op == "<" { return false }

      if rest == "i" || rest == "a" || rest == "f" || rest == "F" || rest == "t" || rest == "T" {
        return true
      }

      return false
    }

    return rest == "g" || rest == "r" || rest == "f" || rest == "F" || rest == "t" || rest == "T"
  }

  private static func runNormal(
    _ cmd: NormalCommand, typed: String, on state: PromptState, buffer: MultilineVimBuffer,
    memory: inout MultilineVimMemory
  ) -> PromptKeyResult? {
    if let op = cmd.op {
      memory.desiredColumn = nil

      return runOperator(
        op, target: cmd.rest, count: cmd.count, typed: typed, on: state, buffer: buffer, memory: &memory)
    }

    if let moved = runVertical(cmd.rest, count: cmd.count, on: state, buffer: buffer, memory: &memory) {
      return moved
    }

    memory.desiredColumn = nil

    if let motion = runMotion(cmd.rest, count: cmd.count, on: state, buffer: buffer, memory: &memory) {
      return state.done { $0.cursor = buffer.normalClamp(motion.to) }
    }

    return runAction(cmd.rest, count: cmd.count, typed: typed, on: state, buffer: buffer, memory: &memory)
  }

  fileprivate static func runVertical(
    _ key: String, count: Int, on state: PromptState, buffer: MultilineVimBuffer, memory: inout MultilineVimMemory
  ) -> PromptKeyResult? {
    let keys = PromptVim.keyNames

    guard key == "j" || key == keys.down || key == "k" || key == keys.up else { return nil }

    let lines = buffer.lineRanges()

    guard lines.count > 1 else { return nil }

    let clamped = min(max(state.cursor, 0), max(0, buffer.count - 1))

    guard let row = lines.firstIndex(where: { clamped >= $0.start && clamped <= $0.end }) else { return nil }

    let currentCol = clamped - lines[row].start
    let preferred = memory.desiredColumn ?? currentCol
    let down = key == "j" || key == keys.down
    let targetRow = min(max(row + (down ? count : -count), 0), lines.count - 1)

    guard targetRow != row else { return nil }

    memory.desiredColumn = preferred

    let target = lines[targetRow]
    let length = target.end - target.start
    let col = length == 0 ? 0 : min(preferred, length - 1)

    return state.done { $0.cursor = target.start + col }
  }

  fileprivate static func runMotion(
    _ rest: String, count: Int, on state: PromptState, buffer: MultilineVimBuffer, memory: inout MultilineVimMemory
  ) -> (to: Int, inclusive: Bool)? {
    let bounds = buffer.lineBounds(at: state.cursor)

    switch rest {
    case "0":
      return (bounds.start, false)
    case "^":
      return (buffer.firstNonBlank(in: bounds), false)
    case "$":
      return (bounds.end > bounds.start ? bounds.end - 1 : bounds.start, true)
    case "gg":
      let lines = buffer.lineRanges()
      let target = lines[min(max(count - 1, 0), max(0, lines.count - 1))]

      return (buffer.firstNonBlank(in: target), false)
    case "G":
      let lines = buffer.lineRanges()
      let target = lines.last ?? (0, 0)

      return (buffer.firstNonBlank(in: target), false)
    case PromptVim.keyNames.backspace:
      guard state.cursor > 0 else { return (0, false) }

      var target = state.cursor

      for _ in 0..<max(1, count) where target > 0 {
        target -= 1
        if target > 0, buffer.units[target] == 0x0A, buffer.units[target - 1] != 0x0A {
          target -= 1
        }
      }

      return (target, false)
    case ";", ",":
      guard let find = memory.lastFind else { return nil }

      let forward = rest == ";" ? find.forward : !find.forward

      guard let hit = buffer.findChar(find.target, from: state.cursor, forward: forward, till: find.till, count: count)
      else { return nil }

      return (hit, forward)
    default:
      if rest.count == 2, let lead = rest.first, ["f", "F", "t", "T"].contains(lead),
        let target = rest.dropFirst().utf16.first
      {
        let forward = lead == "f" || lead == "t"
        let till = lead == "t" || lead == "T"

        memory.lastFind = MultilineVimMemory.Find(target: target, forward: forward, till: till)

        guard let hit = buffer.findChar(target, from: state.cursor, forward: forward, till: till, count: count)
        else { return nil }

        return (hit, forward)
      }

      return nil
    }
  }

  private static func runOperator(
    _ op: String, target: String, count: Int, typed: String, on state: PromptState, buffer: MultilineVimBuffer,
    memory: inout MultilineVimMemory
  ) -> PromptKeyResult? {
    if op == ">" || op == "<" {
      guard target == op else { return state.done() }

      return indentLines(indent: op == ">", count: count, typed: typed, on: state, buffer: buffer, memory: &memory)
    }

    if target == op {
      return operateLines(op, count: count, typed: typed, on: state, buffer: buffer, memory: &memory)
    }

    if let range = buffer.textObject(target, at: state.cursor) {
      return applyRangeOperator(
        op, from: range.from, to: range.to, typed: typed, on: state, buffer: buffer, memory: &memory)
    }

    if let motion = runMotion(target, count: count, on: state, buffer: buffer, memory: &memory) {
      let end = motion.inclusive ? min(buffer.count, motion.to + 1) : motion.to
      let from = min(state.cursor, end)
      let to = max(state.cursor, end)

      return applyRangeOperator(op, from: from, to: to, typed: typed, on: state, buffer: buffer, memory: &memory)
    }

    if let fallback = wordMotion(target, count: count, op: op, on: state, buffer: buffer) {
      return applyRangeOperator(
        op, from: fallback.from, to: fallback.to, typed: typed, on: state, buffer: buffer, memory: &memory)
    }

    return nil
  }

  private static func wordMotion(
    _ target: String, count: Int, op: String, on state: PromptState, buffer: MultilineVimBuffer
  ) -> (from: Int, to: Int)? {
    let line = PromptLine(state.text)
    let key = op == "c" && target == "w" && line.kind(state.cursor) != 0 ? "e" : target

    guard let motion = line.motion(key, from: state.cursor, count: count) else { return nil }

    let end = motion.inclusive ? min(buffer.count, motion.to + 1) : motion.to

    return (min(state.cursor, end), max(state.cursor, end))
  }
}

extension MultilineVim {
  fileprivate static func operateLines(
    _ op: String, count: Int, typed: String, on state: PromptState, buffer: MultilineVimBuffer,
    memory: inout MultilineVimMemory
  ) -> PromptKeyResult {
    let deletion = buffer.lineDeletionRange(from: state.cursor, count: count)

    memory.register = deletion.yanked
    memory.registerLinewise = true

    if op == "y" {
      return state.done(action: .yank(deletion.yanked))
    }

    memory.lastEditKeys = [typed]

    if op == "c" {
      let lines = buffer.lineRanges()
      let clamped = min(max(state.cursor, 0), max(0, buffer.count - 1))
      let startRow = lines.firstIndex { clamped >= $0.start && clamped <= $0.end } ?? 0
      let endRow = min(lines.count - 1, startRow + max(1, count) - 1)
      let from = lines[startRow].start
      let to = lines[endRow].end
      let next = buffer.replacing(from, to, with: "")

      return state.done(action: .yank(deletion.yanked)) {
        $0.text = next
        $0.cursor = from
        $0.mode = .insert
      }
    }

    let next = buffer.replacing(deletion.from, deletion.to, with: "")

    return state.done(action: .yank(deletion.yanked)) {
      $0.text = next
      $0.cursor = deletion.cursor
      $0.mode = .normal
    }
  }

  fileprivate static func applyRangeOperator(
    _ op: String, from: Int, to: Int, typed: String, on state: PromptState, buffer: MultilineVimBuffer,
    memory: inout MultilineVimMemory
  ) -> PromptKeyResult {
    let yanked = buffer.slice(from, to)

    memory.register = yanked
    memory.registerLinewise = false

    if op == "y" {
      return state.done(action: .yank(yanked)) { $0.cursor = from }
    }

    memory.lastEditKeys = [typed]

    let next = buffer.replacing(from, to, with: "")

    return state.done(action: .yank(yanked)) {
      $0.text = next
      $0.cursor = from
      $0.mode = op == "c" ? .insert : .normal
    }
  }

  fileprivate static func indentLines(
    indent: Bool, count: Int, typed: String, on state: PromptState, buffer: MultilineVimBuffer,
    memory: inout MultilineVimMemory
  ) -> PromptKeyResult {
    let lines = buffer.lineRanges()
    let clamped = min(max(state.cursor, 0), max(0, buffer.count - 1))
    let startRow = lines.firstIndex { clamped >= $0.start && clamped <= $0.end } ?? 0
    let endRow = min(lines.count - 1, startRow + max(1, count) - 1)
    let from = lines[startRow].start
    let to = lines[endRow].end
    let segment = buffer.slice(from, to).components(separatedBy: "\n")
    let updated = segment.map { line in
      if indent { return "  " + line }

      if line.hasPrefix("  ") { return String(line.dropFirst(2)) }

      if line.hasPrefix(" ") || line.hasPrefix("\t") { return String(line.dropFirst()) }

      return line
    }
    .joined(separator: "\n")

    memory.lastEditKeys = [typed]

    let next = buffer.replacing(from, to, with: updated)
    let nextBuffer = MultilineVimBuffer(next)
    let cursor = nextBuffer.firstNonBlank(in: nextBuffer.lineBounds(at: from))

    return state.done {
      $0.text = next
      $0.cursor = cursor
    }
  }

  fileprivate static func runAction(
    _ rest: String, count: Int, typed: String, on state: PromptState, buffer: MultilineVimBuffer,
    memory: inout MultilineVimMemory
  ) -> PromptKeyResult? {
    let bounds = buffer.lineBounds(at: state.cursor)

    if rest.count == 2, rest.first == "r", let replacement = rest.dropFirst().first {
      guard state.cursor < bounds.end else { return state.done() }

      let to = min(bounds.end, state.cursor + count)
      let repeated = String(repeating: replacement, count: to - state.cursor)

      memory.lastEditKeys = [typed]

      return state.done {
        $0.text = buffer.replacing(state.cursor, to, with: repeated)
        $0.cursor = max(state.cursor, to - 1)
      }
    }

    switch rest {
    case "I":
      return state.done {
        $0.mode = .insert
        $0.cursor = buffer.firstNonBlank(in: bounds)
      }
    case "A":
      return state.done {
        $0.mode = .insert
        $0.cursor = bounds.end
      }
    case "o", "O":
      let above = rest == "O"
      let insertAt = above ? bounds.start : bounds.end
      let next = buffer.replacing(insertAt, insertAt, with: "\n")

      return state.done {
        $0.text = next
        $0.cursor = above ? bounds.start : bounds.end + 1
        $0.mode = .insert
      }
    case "D":
      let yanked = buffer.slice(state.cursor, bounds.end)

      memory.register = yanked
      memory.registerLinewise = false
      memory.lastEditKeys = [typed]

      return state.done(action: .yank(yanked)) {
        $0.text = buffer.replacing(state.cursor, bounds.end, with: "")
        $0.cursor = max(bounds.start, state.cursor - 1)
      }
    case "C":
      let yanked = buffer.slice(state.cursor, bounds.end)

      memory.register = yanked
      memory.registerLinewise = false
      memory.lastEditKeys = [typed]

      return state.done(action: .yank(yanked)) {
        $0.text = buffer.replacing(state.cursor, bounds.end, with: "")
        $0.cursor = state.cursor
        $0.mode = .insert
      }
    case "S":
      return operateLines("c", count: count, typed: typed, on: state, buffer: buffer, memory: &memory)
    case "x":
      let to = min(bounds.end, state.cursor + count)
      let yanked = buffer.slice(state.cursor, to)

      memory.register = yanked
      memory.registerLinewise = false
      memory.lastEditKeys = [typed]

      return state.done(action: .yank(yanked)) {
        $0.text = buffer.replacing(state.cursor, to, with: "")
        $0.cursor = min(state.cursor, max(bounds.start, bounds.end - (to - state.cursor) - 1))
      }
    case "~":
      guard state.cursor < bounds.end else { return state.done() }

      let to = min(bounds.end, state.cursor + count)
      let toggled = toggleCase(buffer.slice(state.cursor, to))

      memory.lastEditKeys = [typed]

      return state.done {
        $0.text = buffer.replacing(state.cursor, to, with: toggled)
        $0.cursor = min(bounds.end - 1, to)
      }
    case "J":
      return joinLines(count: count, typed: typed, on: state, buffer: buffer, memory: &memory)
    case "p", "P":
      return putRegister(before: rest == "P", on: state, buffer: buffer, memory: memory)
    default:
      return nil
    }
  }

  private static func joinLines(
    count: Int, typed: String, on state: PromptState, buffer: MultilineVimBuffer, memory: inout MultilineVimMemory
  ) -> PromptKeyResult {
    let lines = buffer.lineRanges()
    let clamped = min(max(state.cursor, 0), max(0, buffer.count - 1))
    let startRow = lines.firstIndex { clamped >= $0.start && clamped <= $0.end } ?? 0
    let joins = max(1, count > 1 ? count - 1 : 1)
    let endRow = min(lines.count - 1, startRow + joins)

    guard endRow > startRow else { return state.done() }

    let from = lines[startRow].start
    let to = lines[endRow].end
    var joined = buffer.slice(lines[startRow].start, lines[startRow].end)
    var lastJoinCursor = joined.utf16.count

    for row in (startRow + 1)...endRow {
      let trimmed = buffer.slice(lines[row].start, lines[row].end).drop { $0 == " " || $0 == "\t" }

      lastJoinCursor = joined.utf16.count
      if !trimmed.isEmpty { joined += (joined.isEmpty || joined.hasSuffix(" ") ? "" : " ") + trimmed }
    }

    memory.lastEditKeys = [typed]

    return state.done {
      $0.text = buffer.replacing(from, to, with: joined)
      $0.cursor = from + lastJoinCursor
    }
  }

  private static func putRegister(
    before: Bool, on state: PromptState, buffer: MultilineVimBuffer, memory: MultilineVimMemory
  ) -> PromptKeyResult {
    guard !memory.register.isEmpty else { return state.done() }

    let bounds = buffer.lineBounds(at: state.cursor)

    if memory.registerLinewise {
      if before {
        let insert = memory.register + "\n"
        let next = buffer.replacing(bounds.start, bounds.start, with: insert)
        let cursor = MultilineVimBuffer(next).firstNonBlank(
          in: (bounds.start, bounds.start + memory.register.utf16.count))

        return state.done {
          $0.text = next
          $0.cursor = cursor
        }
      }

      let insert = "\n" + memory.register
      let next = buffer.replacing(bounds.end, bounds.end, with: insert)
      let lineStart = bounds.end + 1
      let cursor = MultilineVimBuffer(next).firstNonBlank(in: (lineStart, lineStart + memory.register.utf16.count))

      return state.done {
        $0.text = next
        $0.cursor = cursor
      }
    }

    let insertAt = before ? state.cursor : min(buffer.count, state.cursor + 1)
    let next = buffer.replacing(insertAt, insertAt, with: memory.register)

    return state.done {
      $0.text = next
      $0.cursor = max(insertAt, insertAt + memory.register.utf16.count - 1)
    }
  }

  fileprivate static func pressVisual(
    _ key: String, on state: PromptState, memory: inout MultilineVimMemory
  ) -> PromptKeyResult? {
    let buffer = MultilineVimBuffer(state.text)
    let anchor = state.anchor ?? state.cursor
    let linewise = state.mode == .visualLine
    let typed = state.pending + key

    if typed == "i" || typed == "a" { return state.waiting(typed) }

    if state.pending == "i" || state.pending == "a" {
      guard let range = buffer.textObject(typed, at: state.cursor), range.to > range.from else {
        return state.done()
      }

      return state.done {
        $0.mode = .visual
        $0.anchor = range.from
        $0.cursor = range.to - 1
      }
    }

    if let moved = runVertical(key, count: 1, on: state, buffer: buffer, memory: &memory) {
      return state.done {
        $0.cursor = moved.state.cursor
        $0.anchor = anchor
      }
    }

    if let motion = runMotion(typed, count: 1, on: state, buffer: buffer, memory: &memory) {
      return state.done {
        $0.cursor = buffer.normalClamp(motion.to)
        $0.anchor = anchor
      }
    }

    let range = buffer.visualRange(anchor: anchor, cursor: state.cursor, linewise: linewise)

    switch typed {
    case "y":
      let yanked = buffer.slice(range.from, range.to)

      memory.register = yanked
      memory.registerLinewise = linewise

      return state.done(action: .yank(yanked)) {
        $0.mode = .normal
        $0.anchor = nil
        $0.cursor = range.from
      }
    case "d", "x", "c", "s":
      let yanked = buffer.slice(range.from, range.to)
      let insert = typed == "c" || typed == "s"

      memory.register = yanked
      memory.registerLinewise = linewise

      return state.done(action: .yank(yanked)) {
        $0.text = buffer.replacing(range.from, range.to, with: "")
        $0.mode = insert ? .insert : .normal
        $0.anchor = nil
        $0.cursor = range.from
      }
    case "U", "u", "~":
      let selected = buffer.slice(range.from, range.to)
      let transformed =
        typed == "U" ? selected.uppercased() : typed == "u" ? selected.lowercased() : toggleCase(selected)

      return state.done {
        $0.text = buffer.replacing(range.from, range.to, with: transformed)
        $0.mode = .normal
        $0.anchor = nil
        $0.cursor = range.from
      }
    default:
      return nil
    }
  }

  fileprivate static func repeatLastEdit(on state: PromptState, memory: inout MultilineVimMemory) -> PromptKeyResult {
    guard let sequence = memory.lastEditKeys.first, !sequence.isEmpty else { return state.done() }

    let savedInsert = memory.lastInsertedText
    var current = state
    var lastAction: PromptAction?

    for character in sequence {
      let key = String(character)

      if let next = pressNormal(key, on: current, memory: &memory) {
        current = next.state
        lastAction = next.action ?? lastAction
      } else if let next = PromptVim.press(key, on: current, kind: .field) {
        current = next.state
        lastAction = next.action ?? lastAction
      }
    }

    if current.mode == .insert, !savedInsert.isEmpty {
      let buffer = MultilineVimBuffer(current.text)
      let inserted = buffer.replacing(current.cursor, current.cursor, with: savedInsert)
      let endCursor = max(0, current.cursor + savedInsert.utf16.count - 1)

      memory.lastInsertedText = savedInsert

      return current.done(action: lastAction) {
        $0.text = inserted
        $0.cursor = endCursor
        $0.mode = .normal
      }
    }

    return PromptKeyResult(state: current, claim: true, action: lastAction)
  }

  private static func toggleCase(_ text: String) -> String {
    String(
      text.map { char in
        if char.isLowercase { return Character(char.uppercased()) }

        if char.isUppercase { return Character(char.lowercased()) }

        return char
      })
  }
}
