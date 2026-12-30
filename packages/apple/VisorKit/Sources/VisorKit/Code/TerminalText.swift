import Foundation

// oxlint-disable-next-line visor/comments -- kept in step with the TypeScript rule by shared fixtures
/// Ported from `packages/shared/src/terminal/terminal-escapes.ts`; `terminal-escapes.fixtures.json` holds both to
/// the same cases.
public enum TerminalText {
  private static let escapes = Pattern(
    #"\x{1B}(?:\[[0-?]*[ -/]*[@-~]|\][^\x{07}\x{1B}\n]*(?:\x{07}|\x{1B}\\)|[ -/]*[0-~])?|\r(?=\n)"#)

  public static func plain(_ text: String) -> String {
    text.unicodeScalars.contains { $0 == "\u{1B}" || $0 == "\r" } ? escapes.removing(from: text) : text
  }
}
