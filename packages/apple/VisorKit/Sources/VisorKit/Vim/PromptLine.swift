import Foundation

struct PromptLine {
  struct Motion {
    let to: Int
    var inclusive = false
  }

  let units: [UInt16]

  init(_ text: String) { units = Array(text.utf16) }

  var count: Int { units.count }

  // oxlint-disable-next-line visor/comments -- JavaScript's \s is these units, and its \w only ASCII letters, digits and _
  // The web's regular expressions read spaces and word characters as JavaScript defines them.
  private static let spaces: Set<UInt16> = [
    0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0xA0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006,
    0x2007, 0x2008, 0x2009, 0x200A, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF,
  ]

  static func isSpace(_ unit: UInt16) -> Bool { spaces.contains(unit) }

  private static func isWord(_ unit: UInt16) -> Bool {
    (0x30...0x39).contains(unit) || (0x41...0x5A).contains(unit) || (0x61...0x7A).contains(unit) || unit == 0x5F
  }

  func kind(_ index: Int) -> Int {
    guard units.indices.contains(index), !Self.isSpace(units[index]) else { return 0 }

    return Self.isWord(units[index]) ? 1 : 2
  }

  var firstNonBlank: Int { units.firstIndex { !Self.isSpace($0) } ?? 0 }

  func text(_ from: Int, _ to: Int) -> String {
    let start = min(max(from, 0), count)

    return String(decoding: units[start..<max(start, min(to, count))], as: UTF16.self)
  }

  func removing(_ from: Int, _ to: Int) -> String { text(0, from) + text(to, count) }

  func after(_ cursor: Int, _ steps: Int) -> Int { steps >= count - cursor ? count : cursor + steps }

  private func nextWord(_ at: Int) -> Int {
    var index = at
    let start = kind(index)

    if start != 0 { while index < count && kind(index) == start { index += 1 } }

    while index < count && kind(index) == 0 { index += 1 }

    return index
  }

  private func previousWord(_ at: Int) -> Int {
    var index = at

    while index > 0 && kind(index - 1) == 0 { index -= 1 }

    let start = kind(index - 1)

    while index > 0 && start != 0 && kind(index - 1) == start { index -= 1 }

    return index
  }

  private func wordEnd(_ at: Int) -> Int {
    var index = at + 1

    while index < count && kind(index) == 0 { index += 1 }

    let start = kind(index)

    while index + 1 < count && kind(index + 1) == start { index += 1 }

    return min(index, max(0, count - 1))
  }

  private func repeated(_ times: Int, from at: Int, _ step: (Int) -> Int) -> Int {
    var index = at

    for _ in 0..<times {
      let next = step(index)

      if next == index { break }

      index = next
    }

    return index
  }

  func motion(_ key: String, from cursor: Int, count steps: Int) -> Motion? {
    let keys = PromptVim.keys

    switch key {
    case "h", keys.left, keys.backspace: return Motion(to: max(0, cursor - steps))
    case "l", keys.right: return Motion(to: min(count, after(cursor, steps)))
    case "0", "^": return Motion(to: 0)
    case "$": return Motion(to: count, inclusive: true)
    case "w": return Motion(to: repeated(steps, from: cursor, nextWord))
    case "b": return Motion(to: repeated(steps, from: cursor, previousWord))
    case "e": return Motion(to: repeated(steps, from: cursor, wordEnd), inclusive: true)
    default: return nil
    }
  }

  func wordObject(at cursor: Int, around: Bool) -> (from: Int, to: Int) {
    let start = kind(cursor)
    var from = cursor
    var to = cursor

    while from > 0 && kind(from - 1) == start { from -= 1 }

    while to < count && kind(to) == start { to += 1 }

    guard around else { return (from, to) }

    let after = to

    while to < count && kind(to) == 0 { to += 1 }

    if to == after { while from > 0 && kind(from - 1) == 0 { from -= 1 } }

    return (from, to)
  }

  func selected(_ state: PromptState) -> (from: Int, to: Int) {
    let anchor = state.anchor ?? state.cursor

    if state.mode == .visualLine { return (0, count) }

    return (min(state.cursor, anchor), min(count, max(state.cursor, anchor) + 1))
  }
}
