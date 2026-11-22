import Foundation
import Testing

@testable import VisorKit

@Test func readsThePagesOpenFiles() throws {
  let report = try JSONDecoder().decode(
    EditorTabsReport.self,
    from: Data(
      #"{"type":"tabs","folder":"/repo","tabs":[{"path":"src/index.ts","name":"index.ts","folder":"src"},{"path":"lib/index.ts","name":"index.ts","folder":"lib"},{"path":"README.md","name":"README.md"}],"active":"lib/index.ts"}"#
        .utf8))

  #expect(report.tabs.map(\.id) == ["src/index.ts", "lib/index.ts", "README.md"])
  #expect(report.tabs.map(\.folder) == ["src", "lib", nil])
  #expect(report.active == "lib/index.ts")
}
