import Foundation

struct MultilineVimBuffer {
  let text: String
  let units: [UInt16]

  init(_ text: String) {
    self.text = text
    units = Array(text.utf16)
  }

  var count: Int { units.count }

  func lineBounds(at index: Int) -> (start: Int, end: Int) {
    let clamped = min(max(index, 0), units.count)
    var start = clamped

    while start > 0, units[start - 1] != 0x0A { start -= 1 }

    var end = clamped

    while end < units.count, units[end] != 0x0A { end += 1 }

    return (start, end)
  }

  func lineRanges() -> [(start: Int, end: Int)] {
    var result: [(start: Int, end: Int)] = []
    var start = 0

    for index in units.indices where units[index] == 0x0A {
      result.append((start, index))
      start = index + 1
    }

    result.append((start, units.count))

    return result
  }

  func firstNonBlank(in range: (start: Int, end: Int)) -> Int {
    var index = range.start

    while index < range.end, isBlank(units[index]) { index += 1 }

    return index < range.end ? index : range.start
  }

  func normalClamp(_ index: Int, onLineAt lineAnchor: Int? = nil) -> Int {
    guard !units.isEmpty else { return 0 }

    let clamped = min(max(index, 0), units.count - 1)

    guard let lineAnchor else { return clamped }

    let bounds = lineBounds(at: lineAnchor)

    guard bounds.end > bounds.start else { return bounds.start }

    return min(max(clamped, bounds.start), bounds.end - 1)
  }

  func slice(_ from: Int, _ to: Int) -> String {
    let safeFrom = min(max(from, 0), units.count)
    let safeTo = min(max(to, safeFrom), units.count)

    return String(decoding: units[safeFrom..<safeTo], as: UTF16.self)
  }

  func replacing(_ from: Int, _ to: Int, with replacement: String) -> String {
    let safeFrom = min(max(from, 0), units.count)
    let safeTo = min(max(to, safeFrom), units.count)
    let updated = Array(units[..<safeFrom]) + Array(replacement.utf16) + Array(units[safeTo...])

    return String(decoding: updated, as: UTF16.self)
  }

  func findChar(_ target: UInt16, from cursor: Int, forward: Bool, till: Bool, count: Int) -> Int? {
    let bounds = lineBounds(at: cursor)
    var position = cursor

    for _ in 0..<max(1, count) {
      var found: Int?

      if forward {
        var scan = position + 1

        while scan < bounds.end {
          if units[scan] == target {
            found = scan
            break
          }

          scan += 1
        }
      } else {
        var scan = position - 1

        while scan >= bounds.start {
          if units[scan] == target {
            found = scan
            break
          }

          scan -= 1
        }
      }

      guard let match = found else { return nil }

      let next = till ? (forward ? match - 1 : match + 1) : match

      if next == position { break }

      position = next
    }

    return position
  }

  func textObject(_ specifier: String, at cursor: Int) -> (from: Int, to: Int)? {
    guard specifier.count == 2 else { return nil }

    let around = specifier.first == "a"
    let kind = specifier.last

    switch kind {
    case "w":
      return wordObject(at: cursor, around: around)
    case "\"", "'", "`":
      guard let quote = kind?.utf16.first else { return nil }

      return quoteObject(quote, at: cursor, around: around)
    case "q":
      return anyQuoteObject(at: cursor, around: around)
    case "(", ")":
      return bracketObject(open: 0x28, close: 0x29, at: cursor, around: around)
    case "[", "]":
      return bracketObject(open: 0x5B, close: 0x5D, at: cursor, around: around)
    case "{", "}":
      return bracketObject(open: 0x7B, close: 0x7D, at: cursor, around: around)
    case "b":
      return anyBracketObject(at: cursor, around: around)
    case "d":
      return digitObject(at: cursor, around: around)
    case "g":
      return (0, units.count)
    default:
      return nil
    }
  }

  func lineDeletionRange(from cursor: Int, count: Int) -> (from: Int, to: Int, cursor: Int, yanked: String) {
    let lines = lineRanges()
    let clamped = min(max(cursor, 0), max(0, units.count - 1))
    let startRow = lines.firstIndex { clamped >= $0.start && clamped <= $0.end } ?? 0
    let endRow = min(lines.count - 1, startRow + max(1, count) - 1)
    let firstStart = lines[startRow].start
    let lastEnd = lines[endRow].end
    let yanked = slice(firstStart, lastEnd)

    if lastEnd < units.count {
      return (firstStart, lastEnd + 1, firstStart, yanked)
    }

    if firstStart > 0 {
      let previousStart = lines[max(0, startRow - 1)].start

      return (firstStart - 1, lastEnd, previousStart, yanked)
    }

    return (0, units.count, 0, yanked)
  }

  func visualRange(anchor: Int, cursor: Int, linewise: Bool) -> (from: Int, to: Int) {
    guard !units.isEmpty else { return (0, 0) }

    let low = min(max(min(anchor, cursor), 0), units.count - 1)
    let high = min(max(max(anchor, cursor), 0), units.count - 1)

    if linewise {
      let first = lineBounds(at: low).start
      let last = lineBounds(at: high).end

      if last < units.count { return (first, last + 1) }

      if first > 0 { return (first - 1, last) }

      return (first, last)
    }

    return (low, min(units.count, high + 1))
  }

  private func wordObject(at cursor: Int, around: Bool) -> (from: Int, to: Int) {
    guard !units.isEmpty else { return (0, 0) }

    let clamped = min(max(cursor, 0), units.count - 1)
    let group = charKind(units[clamped])
    var from = clamped
    var to = clamped

    while from > 0, charKind(units[from - 1]) == group { from -= 1 }

    while to < units.count, charKind(units[to]) == group { to += 1 }

    if !around { return (from, to) }

    let after = to

    while to < units.count, charKind(units[to]) == 0 { to += 1 }

    if to == after {
      while from > 0, charKind(units[from - 1]) == 0 { from -= 1 }
    }

    return (from, to)
  }

  private func quoteObject(_ quote: UInt16, at cursor: Int, around: Bool) -> (from: Int, to: Int)? {
    let bounds = lineBounds(at: cursor)
    var positions: [Int] = []

    for index in bounds.start..<bounds.end where units[index] == quote {
      if index > bounds.start, units[index - 1] == 0x5C { continue }

      positions.append(index)
    }

    var pairIndex = 0

    while pairIndex + 1 < positions.count {
      let open = positions[pairIndex]
      let close = positions[pairIndex + 1]

      if cursor <= close {
        return around ? (open, close + 1) : (open + 1, close)
      }

      pairIndex += 2
    }

    return nil
  }

  private func anyQuoteObject(at cursor: Int, around: Bool) -> (from: Int, to: Int)? {
    let candidates = [UInt16(0x22), 0x27, 0x60].compactMap { quoteObject($0, at: cursor, around: around) }

    return candidates.min { lhs, rhs in
      let lhsContains = cursor >= lhs.from && cursor < lhs.to
      let rhsContains = cursor >= rhs.from && cursor < rhs.to

      if lhsContains != rhsContains { return lhsContains }

      return (lhs.to - lhs.from) < (rhs.to - rhs.from)
    }
  }

  private func bracketObject(open: UInt16, close: UInt16, at cursor: Int, around: Bool) -> (from: Int, to: Int)? {
    guard !units.isEmpty else { return nil }

    let clamped = min(max(cursor, 0), units.count - 1)
    var depth = 0
    var openIndex: Int?
    var scan = clamped

    while scan >= 0 {
      let unit = units[scan]

      if unit == close, scan != clamped {
        depth += 1
      } else if unit == open {
        if depth == 0 {
          openIndex = scan
          break
        }

        depth -= 1
      }

      scan -= 1
    }

    guard let left = openIndex else { return nil }

    depth = 0
    scan = left + 1

    while scan < units.count {
      let unit = units[scan]

      if unit == open {
        depth += 1
      } else if unit == close {
        if depth == 0 {
          return around ? (left, scan + 1) : (left + 1, scan)
        }

        depth -= 1
      }

      scan += 1
    }

    return nil
  }

  private func anyBracketObject(at cursor: Int, around: Bool) -> (from: Int, to: Int)? {
    let pairs: [(UInt16, UInt16)] = [(0x28, 0x29), (0x5B, 0x5D), (0x7B, 0x7D)]
    let found = pairs.compactMap { bracketObject(open: $0.0, close: $0.1, at: cursor, around: around) }

    return found.min { ($0.to - $0.from) < ($1.to - $1.from) }
  }

  private func digitObject(at cursor: Int, around: Bool) -> (from: Int, to: Int)? {
    guard !units.isEmpty else { return nil }

    let clamped = min(max(cursor, 0), units.count - 1)
    var target = clamped

    if !isDigit(units[target]) {
      guard let next = (target..<units.count).first(where: { isDigit(units[$0]) }) else { return nil }

      target = next
    }

    var from = target
    var to = target + 1

    while from > 0, isDigit(units[from - 1]) { from -= 1 }

    while to < units.count, isDigit(units[to]) { to += 1 }

    if around, to < units.count, isBlank(units[to]) { to += 1 }

    return (from, to)
  }

  private func isBlank(_ unit: UInt16) -> Bool { unit == 0x20 || unit == 0x09 }

  private func isDigit(_ unit: UInt16) -> Bool { unit >= 0x30 && unit <= 0x39 }

  private func charKind(_ unit: UInt16) -> Int {
    if unit == 0x20 || unit == 0x09 || unit == 0x0A || unit == 0x0D { return 0 }

    if (unit >= 0x30 && unit <= 0x39) || (unit >= 0x41 && unit <= 0x5A) || (unit >= 0x61 && unit <= 0x7A)
      || unit == 0x5F
    {
      return 1
    }

    return 2
  }
}
