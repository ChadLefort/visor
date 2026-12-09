import Testing

@testable import VisorKit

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
