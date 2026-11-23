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

private func tree(_ paths: [String], changed: [String: String] = [:], folders: [String] = []) -> FileTree {
  FileTree(files: paths.map { ($0, changed[$0]) }, folders: folders)
}

@Test func laysOutFilesLikeTheWebTree() throws {
  let cases = try sharedFixture("packages/editor/src/tree/file-tree.fixtures.json", as: [TreeCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    let built = tree(item.paths, folders: item.folders ?? [])
    let rows = built.rows(open: built.allFolders, query: item.query ?? "").map {
      TreeCase.Row(path: $0.path, name: $0.name, depth: $0.depth, folder: $0.kind == .folder)
    }

    #expect(rows == item.rows, "\(item.name)")
  }
}

@Test func showsOnlyTheOpenFolders() {
  let built = tree(["src/lib/x.ts", "src/a.ts", "docs/b.md", "README.md"])

  #expect(built.rows(open: []).map(\.path) == ["docs", "src", "README.md"])
  #expect(built.rows(open: ["src"]).map(\.path) == ["docs", "src", "src/lib", "src/a.ts", "README.md"])
  // A folder inside a closed one stays hidden, however it was left.
  #expect(built.rows(open: ["src/lib"]).map(\.path) == ["docs", "src", "README.md"])
  #expect(built.rows(open: ["src"]).first { $0.path == "src" }?.isOpen == true)
}

@Test func marksTheFoldersHoldingChanges() {
  let built = tree(
    ["apps/web/src/main.ts", "apps/web/index.html", "apps/ios/a.swift", "README.md"],
    changed: ["apps/web/src/main.ts": "modified", "README.md": "untracked"])
  let rows = Dictionary(uniqueKeysWithValues: built.rows(open: built.allFolders).map { ($0.path, $0) })

  #expect(rows["apps"]?.holdsChanges == true)
  #expect(rows["apps/web"]?.holdsChanges == true)
  #expect(rows["apps/web/src"]?.holdsChanges == true)
  #expect(rows["apps/ios"]?.holdsChanges == false)
  #expect(rows["apps/web/src/main.ts"]?.status == "modified")
  #expect(rows["README.md"]?.status == "untracked")
  #expect(rows["apps/web/index.html"]?.status == nil)
}

@Test func searchesWithoutTheOwnersFolders() {
  let built = tree(["src/lib/x.ts", "src/a.ts", "docs/b.md"])

  // What's open outside the search doesn't matter to it, and a folder closed during it stays closed.
  #expect(built.rows(open: ["docs"], query: "x.ts").map(\.path) == ["src", "src/lib", "src/lib/x.ts"])
  #expect(built.rows(open: [], query: "x.ts", closedInSearch: ["src/lib"]).map(\.path) == ["src", "src/lib"])
  #expect(built.rows(open: [], query: "nothing").isEmpty)
  #expect(built.rows(open: [], query: "   ").map(\.path) == ["docs", "src"])
}

@Test func aNewSearchOpensWhatTheLastOneClosed() {
  let built = tree(["src/lib/x.ts", "src/a.ts", "docs/b.md"])
  var browsing = FileTree.Browsing(open: ["docs"])

  browsing.query = "x.ts"
  browsing.toggle("src/lib")
  #expect(built.rows(browsing).map(\.path) == ["src", "src/lib"])
  #expect(browsing.open == ["docs"])

  browsing.query = "x.t"
  #expect(built.rows(browsing).map(\.path) == ["src", "src/lib", "src/lib/x.ts"])

  browsing.query = ""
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
  let rows = built.rows(FileTree.Browsing(open: built.allFolders))

  #expect(rows.map(\.path) == ["docs", "docs/new.md", "src", "src/a.ts"])
  #expect(rows.map(\.status) == [nil, "renamed", nil, "added"])
  #expect(rows.allSatisfy { $0.holdsChanges })
}

@Test func readsTheEmptyFoldersTheServerLists() throws {
  let read = try JSONDecoder().decode(
    CodeTree.self,
    from: Data(#"{"files":[{"path":"a/b.ts","status":"added"}],"folders":["empty"],"truncated":false}"#.utf8))

  #expect(FileTree(read).rows(open: []).map(\.path) == ["a", "empty"])
}
