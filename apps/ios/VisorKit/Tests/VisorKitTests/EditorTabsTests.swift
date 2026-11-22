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
  #expect(report.activeTab?.path == "lib/index.ts")
}

@Test func aFileWithoutATabIsntOneOfThem() throws {
  let report = try JSONDecoder().decode(
    EditorTabsReport.self,
    from: Data(#"{"folder":"/repo","tabs":[{"path":"src/a.ts","name":"a.ts"}]}"#.utf8))

  #expect(report.active == nil)
  #expect(report.activeTab == nil)
}
