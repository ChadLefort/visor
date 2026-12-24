import Testing

@testable import VisorKit

struct PatchTests {
  private struct Shared: Decodable {
    let name: String
    let patch: String
    let lines: [[String]]
  }

  @Test func readsTheSameLinesAsTheWeb() throws {
    let cases: [Shared] = try sharedFixture("apps/app/src/web/diff/patch-lines.fixtures.json")

    for item in cases {
      let lines = PatchFile.parse(item.patch).flatMap(\.hunks).flatMap(\.lines)

      #expect(lines.map { ["\($0.kind)", $0.text] } == item.lines, "\(item.name)")
    }
  }

  private let patch = """
    diff --git a/src/login.ts b/src/login.ts
    index 1111111..2222222 100644
    --- a/src/login.ts
    +++ b/src/login.ts
    @@ -10,4 +10,5 @@ export const login = () => {
       const next = read();
    -  redirect(next);
    +  if (next !== here) redirect(next);
    +  else stay();
       return next;
    diff --git a/docs/new.md b/docs/new.md
    new file mode 100644
    --- /dev/null
    +++ b/docs/new.md
    @@ -0,0 +1,2 @@
    +# New
    +- a line
    \\ No newline at end of file
    diff --git a/old.png b/old.png
    deleted file mode 100644
    Binary files a/old.png and /dev/null differ
    diff --git a/a.txt b/b.txt
    similarity index 100%
    rename from a.txt
    rename to b.txt
    """

  @Test func aLineThatLooksLikeAHeaderInsideAHunkIsKept() throws {
    let patch = """
      diff --git a/q.sql b/q.sql
      --- a/q.sql
      +++ b/q.sql
      @@ -1,2 +1,2 @@
      --- a comment
      +++ another
       select 1;
      """

    let lines = try #require(PatchFile.parse(patch).first?.hunks.first?.lines)

    #expect(lines.map(\.kind) == [.removed, .added, .context])
    #expect(lines.map(\.text) == ["-- a comment", "++ another", "select 1;"])
  }

  @Test func readsFilesHunksAndLineNumbers() throws {
    let files = PatchFile.parse(patch)

    #expect(files.map(\.path) == ["src/login.ts", "docs/new.md", "old.png", "b.txt"])
    #expect(files[0].added == 2)
    #expect(files[0].removed == 1)
    #expect(files[0].prevObjectId == "1111111")
    #expect(files[0].newObjectId == "2222222")
    #expect(files[1].prevObjectId == nil)
    #expect(files[1].newObjectId == nil)
    #expect(files[2].hunks.isEmpty)
    #expect(files[3].from == "a.txt")
    #expect(files.map(\.change) == ["modified", "added", "deleted", "renamed"])

    let lines = try #require(files[0].hunks.first?.lines)

    #expect(lines.map(\.old) == [10, 11, nil, nil, 12])
    #expect(lines.map(\.new) == [10, nil, 11, 12, 13])
    #expect(files[1].hunks[0].lines.last?.kind == .note)
  }
}
