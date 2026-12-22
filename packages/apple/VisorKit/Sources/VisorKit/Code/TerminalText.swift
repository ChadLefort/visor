import Foundation

// oxlint-disable-next-line visor/comments -- kept in step with the TypeScript rule by shared fixtures
/// Ported from `packages/shared/src/terminal/terminal-escapes.ts`; `terminal-escapes.fixtures.json` holds both to
/// the same cases.
public enum TerminalText {
  private static let escape: Unicode.Scalar = "\u{1B}"
  private static let bell: Unicode.Scalar = "\u{07}"

  public static func plain(_ text: String) -> String {
    guard text.unicodeScalars.contains(where: { $0 == escape || $0 == "\r" }) else { return text }

    let scalars = Array(text.unicodeScalars)
    var shown = String.UnicodeScalarView()
    var index = 0

    while index < scalars.count {
      let scalar = scalars[index]

      if scalar == escape {
        index = sequenceEnd(scalars, from: index + 1)
      } else {
        if scalar != "\r" || index + 1 == scalars.count || scalars[index + 1] != "\n" { shown.append(scalar) }

        index += 1
      }
    }

    return String(shown)
  }

  private static func sequenceEnd(_ scalars: [Unicode.Scalar], from start: Int) -> Int {
    controlSequenceEnd(scalars, from: start) ?? commandEnd(scalars, from: start) ?? shortEnd(scalars, from: start)
      ?? start
  }

  private static func controlSequenceEnd(_ scalars: [Unicode.Scalar], from start: Int) -> Int? {
    guard start < scalars.count, scalars[start] == "[" else { return nil }

    let parameters = skip(scalars, from: start + 1, while: 0x30...0x3F)

    return final(scalars, at: skip(scalars, from: parameters, while: 0x20...0x2F), in: 0x40...0x7E)
  }

  private static func commandEnd(_ scalars: [Unicode.Scalar], from start: Int) -> Int? {
    guard start < scalars.count, scalars[start] == "]" else { return nil }

    var index = start + 1

    while index < scalars.count, ![bell, escape, "\n"].contains(scalars[index]) { index += 1 }

    guard index < scalars.count else { return nil }

    if scalars[index] == bell { return index + 1 }

    return scalars[index] == escape && index + 1 < scalars.count && scalars[index + 1] == "\\" ? index + 2 : nil
  }

  private static func shortEnd(_ scalars: [Unicode.Scalar], from start: Int) -> Int? {
    final(scalars, at: skip(scalars, from: start, while: 0x20...0x2F), in: 0x30...0x7E)
  }

  private static func skip(_ scalars: [Unicode.Scalar], from start: Int, while range: ClosedRange<UInt32>) -> Int {
    var index = start

    while index < scalars.count, range.contains(scalars[index].value) { index += 1 }

    return index
  }

  private static func final(_ scalars: [Unicode.Scalar], at index: Int, in range: ClosedRange<UInt32>) -> Int? {
    index < scalars.count && range.contains(scalars[index].value) ? index + 1 : nil
  }
}
