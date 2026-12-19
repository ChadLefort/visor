import VisorKit

enum WordDiff {
  static func changed(_ old: String, _ new: String) -> (old: Range<Int>, new: Range<Int>)? {
    let before = Array(old)
    let after = Array(new)
    var start = 0

    while start < before.count, start < after.count, before[start] == after[start] { start += 1 }

    var end = 0

    while end < before.count - start, end < after.count - start,
      before[before.count - 1 - end] == after[after.count - 1 - end]
    {
      end += 1
    }

    while start > 0, word(before[start - 1]), splits(before, after, at: start) { start -= 1 }

    while end > 0, word(before[before.count - end]),
      splits(before, after, before: before.count - end, after: after.count - end, from: start)
    {
      end -= 1
    }

    guard start > 0 || end > 0 else { return nil }

    let removed = start..<(before.count - end)
    let added = start..<(after.count - end)

    return removed.isEmpty && added.isEmpty ? nil : (removed, added)
  }

  static func ranges<Row: DiffRow>(_ rows: [SplitRow<Row>]) -> [String: Range<Int>] {
    var ranges: [String: Range<Int>] = [:]

    for case .pair(let old?, let new?) in rows where old.line.kind == .removed && new.line.kind == .added {
      if let changed = changed(old.line.text, new.line.text) {
        ranges[old.id] = changed.old
        ranges[new.id] = changed.new
      }
    }

    return ranges
  }

  private static func splits(_ before: [Character], _ after: [Character], at index: Int) -> Bool {
    (index < before.count && word(before[index])) || (index < after.count && word(after[index]))
  }

  private static func splits(
    _ before: [Character], _ after: [Character], before oldEnd: Int, after newEnd: Int, from start: Int
  ) -> Bool {
    (oldEnd - 1 >= start && word(before[oldEnd - 1])) || (newEnd - 1 >= start && word(after[newEnd - 1]))
  }

  private static func word(_ character: Character) -> Bool {
    character.isLetter || character.isNumber || character == "_"
  }
}
