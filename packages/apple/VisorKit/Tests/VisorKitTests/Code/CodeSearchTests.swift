import Foundation
import Testing

@testable import VisorKit

@Suite("CodeSearch")
struct CodeSearchTests {
  @Test("decodes files search results with line number")
  func decodesFiles() throws {
    let json = """
      {
        "mode": "files",
        "files": [
          { "path": "src/app.ts", "status": "modified" },
          { "path": "README.md" }
        ],
        "total": 42,
        "line": 17
      }
      """
    let decoded = try JSONDecoder().decode(CodeSearch.self, from: Data(json.utf8))

    guard case .files(let files, let total, let line) = decoded else {
      Issue.record("Expected files result")
      return
    }

    #expect(total == 42)
    #expect(line == 17)
    #expect(files.count == 2)
    #expect(files[0].path == "src/app.ts")
    #expect(files[0].status == "modified")
    #expect(files[1].path == "README.md")
    #expect(files[1].status == nil)
  }

  @Test("decodes grep search results with ranges and flags")
  func decodesGrep() throws {
    let json = """
      {
        "mode": "grep",
        "lines": [
          {
            "path": "src/index.ts",
            "line": 9,
            "text": "  const hello = 'world';",
            "ranges": [[8, 13]]
          }
        ],
        "error": "invalid regex",
        "stoppedEarly": true
      }
      """
    let decoded = try JSONDecoder().decode(CodeSearch.self, from: Data(json.utf8))

    guard case .grep(let lines, let error, let stoppedEarly) = decoded else {
      Issue.record("Expected grep result")
      return
    }

    #expect(error == "invalid regex")
    #expect(stoppedEarly == true)
    #expect(lines.count == 1)
    #expect(lines[0].path == "src/index.ts")
    #expect(lines[0].line == 9)
    #expect(lines[0].ranges == [[8, 13]])
  }
}
