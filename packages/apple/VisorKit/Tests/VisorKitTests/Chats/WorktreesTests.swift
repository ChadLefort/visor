import Foundation
import Testing

@testable import VisorKit

@Test func readsAProjectsWorktreesAsTheServerListsThem() throws {
  let json = """
    [{"path":"/repos/site.worktrees/TEST-1-fix","branch":"TEST-1-fix","ticket":"TEST-1",
      "usedAt":"2026-11-21T09:00:00.000Z"},
     {"path":"/repos/site.worktrees/spike","branch":"spike"}]
    """
  let worktrees = try JSONDecoder().decode([Worktree].self, from: Data(json.utf8))

  #expect(worktrees.map(\.branch) == ["TEST-1-fix", "spike"])
  #expect(worktrees[0].ticket == "TEST-1")
  #expect(worktrees[0].used == ISO8601.date("2026-11-21T09:00:00Z"))
  #expect(worktrees[1].ticket == nil)
  #expect(worktrees[1].used == nil)
}

@Test func aNewChatAsksForTheWorktreeItsPlaceNames() throws {
  let worktree = try JSONDecoder().decode(
    Worktree.self, from: Data(#"{"path":"/repos/site.worktrees/spike","branch":"spike"}"#.utf8))

  func sent(_ place: NewChatPlace) throws -> [String: JSONValue] {
    var chat = NewChat(content: "Hi", folder: "/repos/site")

    chat.mode = place.mode
    chat.worktree = place.worktree

    return try JSONDecoder().decode([String: JSONValue].self, from: JSONEncoder().encode(chat))
  }

  let directory = try sent(.directory)

  #expect(directory["folder"] == .string("/repos/site"))
  #expect(directory["mode"] == .string("folder"))
  #expect(directory["worktree"] == nil)

  let fresh = try sent(.newWorktree)

  #expect(fresh["mode"] == .string("worktree"))
  #expect(fresh["worktree"] == nil)

  let existing = try sent(.existing(worktree))

  #expect(existing["mode"] == .string("worktree"))
  #expect(existing["worktree"] == .string("/repos/site.worktrees/spike"))
}
