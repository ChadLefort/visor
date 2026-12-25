import Foundation
import Testing
import VisorKit

@testable import Visor

@MainActor
struct DiffColorsTests {
  @Test func aFilesColorsGoOnlyWhenItsTextChanges() throws {
    let old = PatchFile.parse(patch("a.ts", "one") + patch("b.ts", "two"))
    let new = PatchFile.parse(patch("a.ts", "one") + patch("b.ts", "three"))
    let highlight = try JSONDecoder().decode(
      CodeHighlight.self,
      from: Data(##"{"language":"ts","theme":"dark","background":"#000000","colors":[],"lines":[]}"##.utf8))
    let colors = DiffColors()

    colors.set(highlight, for: "a.ts")
    colors.set(highlight, for: "b.ts")
    colors.keep(for: new, after: old)

    #expect(colors["a.ts"].highlight == highlight)
    #expect(colors["b.ts"].highlight == nil)
    #expect(DiffColors.look(of: old[0]) == DiffColors.look(of: new[0]))
    #expect(DiffColors.look(of: old[1]) != DiffColors.look(of: new[1]))
  }

  @Test func theLongestLinesAreFoundInOnePass() {
    #expect(CodeLine.longest(2, of: ["one", "three", "", "eleven", "two"]) == ["eleven", "three"])
    #expect(CodeLine.longest(2, of: ["one"]) == ["one"])
  }

  private func patch(_ path: String, _ added: String) -> String {
    """
    diff --git a/\(path) b/\(path)
    --- a/\(path)
    +++ b/\(path)
    @@ -1,1 +1,2 @@
     first
    +\(added)

    """
  }
}
