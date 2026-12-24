import Foundation
import Testing

@testable import VisorKit

private struct PatchLinesCase: Decodable {
  let name: String
  let lines: [[String]]
}

@Test func anEditWithWindowsLineEndingsShowsEachLine() throws {
  let cases = try sharedFixture("apps/app/src/web/diff/patch-lines.fixtures.json", as: [PatchLinesCase].self)

  for item in cases {
    let before = item.lines.filter { $0[0] != "added" }.map { $0[1] }
    let after = item.lines.filter { $0[0] != "removed" }.map { $0[1] }
    let edit = JSONValue.object([
      "path": .string("a.cs"), "oldText": .string(before.joined(separator: "\r\n")),
      "newText": .string(after.joined(separator: "\r\n")),
    ])
    let arguments = String(decoding: try JSONEncoder().encode(edit), as: UTF8.self)
    let shown = ToolPresentation(live: LiveTool(id: "t", name: "edit", arguments: arguments, output: ""))

    #expect(shown.diff.map(\.text) == before + after, "\(item.name)")
  }
}

private struct ToolSummaryCases: Decodable {
  struct Failure: Decodable {
    let name: String
    let text: String
    let line: String
  }

  struct Change: Decodable {
    let before: String
    let after: String
  }

  struct Edit: Decodable {
    let name: String
    let changes: [Change]
    let added: Int
    let removed: Int
  }

  let failures: [Failure]
  let edits: [Edit]
}

@Test func summarizesToolsLikeTypeScript() throws {
  let cases = try sharedFixture("packages/shared/src/tools/tool-summary.fixtures.json", as: ToolSummaryCases.self)

  try #require(!cases.failures.isEmpty && !cases.edits.isEmpty)

  for item in cases.failures { #expect(ToolPresentation.failureLine(item.text) == item.line, "\(item.name)") }

  for item in cases.edits {
    let stats = ToolPresentation.editStats(item.changes.map { (before: $0.before, after: $0.after) })

    #expect(stats.added == item.added && stats.removed == item.removed, "\(item.name)")
  }
}
