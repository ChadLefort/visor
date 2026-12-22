import Foundation
import Testing

@testable import VisorKit

private struct TreeCase: Decodable {
  struct Row: Decodable, Equatable {
    let path: String
    let name: String
    let depth: Int
    let folder: Bool
  }

  let name: String
  let paths: [String]
  let folders: [String]?
  let query: String?
  let rows: [Row]
}

private func tree(_ paths: [String], changed: [String: String] = [:], directories: [String] = []) -> FileTree {
  FileTree(files: paths.map { ($0, changed[$0]) }, directories: directories)
}

@Test func laysOutFilesLikeTheWebTree() throws {
  let cases = try sharedFixture("packages/editor/src/tree/file-tree.fixtures.json", as: [TreeCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    let built = tree(item.paths, directories: item.folders ?? [])
    let rows = built.rows(FileTree.Browsing(open: built.allDirectories, query: item.query ?? "")).map {
      TreeCase.Row(path: $0.path, name: $0.name, depth: $0.depth, folder: $0.kind == .directory)
    }

    #expect(rows == item.rows, "\(item.name)")
  }
}

@Test func showsOnlyTheOpenDirectories() {
  let built = tree(["src/lib/x.ts", "src/a.ts", "docs/b.md", "README.md"])

  let rows = { (open: Set<String>) in built.rows(FileTree.Browsing(open: open)) }

  #expect(rows([]).map(\.path) == ["docs", "src", "README.md"])
  #expect(rows(["src"]).map(\.path) == ["docs", "src", "src/lib", "src/a.ts", "README.md"])
  #expect(rows(["src/lib"]).map(\.path) == ["docs", "src", "README.md"])
  #expect(rows(["src"]).first { $0.path == "src" }?.isOpen == true)
}

@Test func marksTheDirectoriesHoldingChanges() {
  let built = tree(
    ["apps/web/src/main.ts", "apps/web/index.html", "apps/ios/a.swift", "README.md"],
    changed: ["apps/web/src/main.ts": "modified", "README.md": "untracked"])
  let rows = Dictionary(
    uniqueKeysWithValues: built.rows(FileTree.Browsing(open: built.allDirectories)).map { ($0.path, $0) })

  #expect(rows["apps"]?.holdsChanges == true)
  #expect(rows["apps/web"]?.holdsChanges == true)
  #expect(rows["apps/web/src"]?.holdsChanges == true)
  #expect(rows["apps/ios"]?.holdsChanges == false)
  #expect(rows["apps/web/src/main.ts"]?.status == "modified")
  #expect(rows["README.md"]?.status == "untracked")
  #expect(rows["apps/web/index.html"]?.status == nil)
}

@Test func searchesWithoutTheOwnersDirectories() {
  let built = tree(["src/lib/x.ts", "src/a.ts", "docs/b.md"])
  var browsing = FileTree.Browsing(open: ["docs"])

  browsing.query = "x.ts"
  #expect(built.rows(browsing).map(\.path) == ["src", "src/lib", "src/lib/x.ts"])
  browsing.toggle("src/lib")
  #expect(built.rows(browsing).map(\.path) == ["src", "src/lib"])
  #expect(browsing.open == ["docs"])
  browsing.query = "x.t"
  #expect(built.rows(browsing).map(\.path) == ["src", "src/lib", "src/lib/x.ts"])

  browsing.query = "nothing"
  #expect(built.rows(browsing).isEmpty)

  browsing.query = "   "
  browsing.toggle("src")
  #expect(browsing.open == ["docs", "src"])
  #expect(built.rows(browsing).map(\.path) == ["docs", "docs/b.md", "src", "src/lib", "src/a.ts"])
}

@Test func listsAPatchsFilesByHowTheyChanged() {
  let patch = """
    diff --git a/src/a.ts b/src/a.ts
    new file mode 100644
    --- /dev/null
    +++ b/src/a.ts
    @@ -0,0 +1 @@
    +a
    diff --git a/old.md b/docs/new.md
    rename from old.md
    rename to docs/new.md
    """
  let built = FileTree(changed: PatchFile.parse(patch))
  let rows = built.rows(FileTree.Browsing(open: built.allDirectories))

  #expect(rows.map(\.path) == ["docs", "docs/new.md", "src", "src/a.ts"])
  #expect(rows.map(\.status) == [nil, "renamed", nil, "added"])
  #expect(rows.allSatisfy { $0.holdsChanges })
}

@Test func listsEveryFileFlatByItsPath() {
  let files = tree(["src/lib/x.ts", "README.md", "src/a.ts"], changed: ["src/a.ts": "modified"]).files

  #expect(files.map(\.path) == ["README.md", "src/a.ts", "src/lib/x.ts"])
  #expect(files.map(\.name) == ["README.md", "a.ts", "x.ts"])
  #expect(files.allSatisfy { $0.depth == 0 && $0.kind == .file })
  #expect(files.map(\.status) == [nil, "modified", nil])
}

@Test func readsTheEmptyDirectoriesTheServerLists() throws {
  let read = try JSONDecoder().decode(
    CodeTree.self,
    from: Data(#"{"files":[{"path":"a/b.ts","status":"added"}],"folders":["empty"],"truncated":false}"#.utf8))

  #expect(FileTree(read).rows(FileTree.Browsing()).map(\.path) == ["a", "empty"])
}
