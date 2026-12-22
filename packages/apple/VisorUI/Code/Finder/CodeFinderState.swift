import SwiftUI
import VisorKit

@Observable @MainActor
final class CodeFinderState {
  static let shared = CodeFinderState()

  enum PickerKind: String, CaseIterable, Hashable {
    case files
    case grep

    var title: String {
      switch self {
      case .files: "Files"
      case .grep: "Grep"
      }
    }
  }

  enum GrepKind: String, CaseIterable, Hashable {
    case plain
    case regex
    case fuzzy

    var title: String {
      switch self {
      case .plain: "Plain"
      case .regex: "Regex"
      case .fuzzy: "Fuzzy"
      }
    }

    var searchMode: CodeSearchMode {
      switch self {
      case .plain: .plain
      case .regex: .regex
      case .fuzzy: .fuzzy
      }
    }
  }

  var open: PickerKind?
  var lifting = false
  var grep: GrepKind = .plain
  var options = CodeGrepOptions()

  var isOpen: Bool { open != nil }

  func toggle(_ kind: PickerKind) {
    if open == kind {
      open = nil
    } else {
      open = kind
    }
  }

  func show(_ kind: PickerKind) {
    open = kind
  }

  func close() {
    open = nil
    lifting = false
  }
}

struct FinderRow: Identifiable, Hashable {
  let id: String
  let path: String
  let line: Int?
  let status: String?
  let text: String?
  let ranges: [[Int]]

  var name: String {
    if let slash = path.lastIndex(of: "/") {
      return String(path[path.index(after: slash)...])
    }

    return path
  }

  var directory: String {
    if let slash = path.lastIndex(of: "/") {
      return String(path[...slash])
    }

    return ""
  }

  static func from(_ result: CodeSearch?) -> [Self] {
    guard let result else { return [] }

    switch result {
    case .files(let files, _, let line):
      return files.map { file in
        FinderRow(id: file.path, path: file.path, line: line, status: file.status, text: nil, ranges: [])
      }
    case .grep(let lines, _, _):
      return lines.enumerated().map { index, match in
        FinderRow(
          id: "\(index):\(match.path):\(match.line)", path: match.path, line: match.line, status: nil,
          text: match.text, ranges: match.ranges)
      }
    }
  }

  static func highlightMatch(text: String, ranges: [[Int]]) -> AttributedString {
    let units = Array(text.utf16)
    var leading = 0

    while leading < units.count, let scalar = UnicodeScalar(units[leading]),
      CharacterSet.whitespacesAndNewlines.contains(scalar)
    {
      leading += 1
    }

    let sorted = ranges.compactMap { pair -> (Int, Int)? in
      guard pair.count >= 2 else { return nil }

      let start = max(0, min(units.count, pair[0]))
      let end = max(start, min(units.count, pair[1]))

      return end > start ? (start, end) : nil
    }
    .sorted { $0.0 < $1.0 }

    var output = AttributedString()
    var cursor = leading

    for (start, end) in sorted {
      if end <= cursor { continue }

      if start > cursor {
        output.append(AttributedString(String(decoding: units[cursor..<start], as: UTF16.self)))
      }

      let matchStart = max(start, cursor)
      var marked = AttributedString(String(decoding: units[matchStart..<end], as: UTF16.self))

      marked.foregroundColor = Palette.blue
      marked.font = .mono(13, weight: .bold)
      output.append(marked)
      cursor = end
    }

    if cursor < units.count {
      output.append(AttributedString(String(decoding: units[cursor...], as: UTF16.self)))
    }

    return output
  }

  static func highlightFileName(_ name: String, query: String, baseColor: Color) -> AttributedString {
    let raw = query.trimmingCharacters(in: .whitespaces)
    let withoutLine = raw.split(separator: ":", maxSplits: 1).first.map(String.init) ?? raw
    let needle = withoutLine.split(separator: "/").last.map(String.init) ?? withoutLine

    guard !needle.isEmpty else {
      var plain = AttributedString(name)

      plain.foregroundColor = baseColor

      return plain
    }

    let lowerName = Array(name.lowercased())
    let lowerNeedle = Array(needle.lowercased())
    var matched = Set<Int>()
    var at = 0

    for ch in lowerNeedle {
      guard let found = lowerName[at...].firstIndex(of: ch) else {
        matched.removeAll()
        break
      }

      matched.insert(found)
      at = found + 1
    }

    if matched.isEmpty {
      var plain = AttributedString(name)

      plain.foregroundColor = baseColor

      return plain
    }

    var result = AttributedString()

    for (index, character) in name.enumerated() {
      var piece = AttributedString(String(character))

      if matched.contains(index) {
        piece.foregroundColor = Palette.blue
        piece.font = .mono(13, weight: .bold)
      } else {
        piece.foregroundColor = baseColor
      }

      result.append(piece)
    }

    return result
  }
}
