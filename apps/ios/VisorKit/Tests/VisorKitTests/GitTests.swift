import Foundation
import Testing

@testable import VisorKit

/// The Git panel's answers as the server sends them, from `git.fixtures.json`, which its own tests
/// check against the schemas.
private struct GitCases: Decodable {
  struct Previews: Decodable {
    let rebase: GitPreview
    let deleteBranch: GitPreview
    let pull: GitPreview
  }

  struct Results: Decodable {
    let done: GitActionResult
    let refused: GitActionResult
    let stopped: GitActionResult
    let failed: GitActionResult
  }

  struct Graphs: Decodable {
    let search: GitGraphPage
    let focus: GitGraphPage
    let author: GitGraphPage
  }

  let status: GitStatus
  let stoppedStatus: GitStatus
  let graph: GitGraphPage
  let graphs: Graphs
  let authors: GitAuthorsPage
  let refs: GitRefsPage
  let previews: Previews
  let results: Results
  let ask: GitAsked
  let resolve: Resolve
}

private struct Resolve: Decodable {
  struct Request: Decodable { let hashes: [String] }

  let request: Request
  let answer: GitResolved
}

private let fixturePath = "packages/shared/src/git.fixtures.json"

private func cases() throws -> GitCases { try sharedFixture(fixturePath) }

private func raw() throws -> JSONValue { try sharedFixture(fixturePath) }

@Test func readsWhereTheBranchStandsAndWhatChanged() throws {
  let status = try cases().status

  #expect(status.branch == "TEST-431-add-greeting-banner")
  #expect(status.upstream?.ahead == 1)
  #expect(status.main == GitDistance(name: "main", ahead: 2, behind: 0))
  #expect(status.remotes == ["origin"])
  #expect(status.operation == nil)
  #expect(status.staged.map(\.path) == ["src/banner.ts"])
  #expect(status.unstaged.map(\.change) == ["modified", "untracked"])
}

@Test func anUntrackedFileHasNoLineCounts() throws {
  let unstaged = try cases().status.unstaged

  #expect(unstaged.first?.counts.map { [$0.added, $0.removed] } == [1, 1])
  #expect(unstaged.last?.counts == nil)
}

@Test func readsAStoppedRebaseAndItsConflicts() throws {
  let status = try cases().stoppedStatus

  #expect(status.branch == nil)
  #expect(status.operation?.kind == "rebase")
  #expect(status.operation?.conflicts == ["src/greeting.ts"])
  #expect(status.operation?.step == 2)
  #expect(status.unstaged.first?.change == "conflicted")
}

@Test func readsTheGraphAsTheServerLaidItOut() throws {
  let graph = try cases().graph
  let rows = try #require(try raw()["graph"]?["rows"]?.array)

  #expect(graph.rows.count == rows.count)
  #expect(graph.lanes == 2)
  #expect(graph.overflow == 1)
  #expect(graph.hidden == 2)
  #expect(graph.rows.map(\.color) == rows.map { $0["color"]?.string })
  #expect(graph.rows.flatMap(\.segments).allSatisfy { $0.half != .unknown })
  #expect(graph.rows.map(\.hidden).max() == graph.hidden)
}

@Test func readsASearchsMatchesByTheirRowsWithoutChangingTheRows() throws {
  let cases = try cases()
  let found = try #require(cases.graphs.search.search)

  #expect(cases.graph.search == nil)
  #expect(cases.graphs.search.rows == cases.graph.rows)
  #expect(found.total == found.matches.count)
  #expect(found.matches.allSatisfy { cases.graph.rows[$0.row].id == $0.id })
}

@Test func readsAFocusAsFadedRowsAndAnAuthorFilterAsAList() throws {
  let graphs = try cases().graphs

  #expect(graphs.focus.rows.contains { $0.dim })
  #expect(graphs.focus.rows.contains { !$0.dim })
  #expect(graphs.author.rows.allSatisfy { $0.segments.isEmpty && !$0.dim })
  #expect(Set(graphs.author.rows.map(\.author.email)).count == 1)
}

@Test func readsEachAuthorWithTheirPictureAndMonogramColour() throws {
  let authors = try cases().authors.authors

  #expect(!authors.isEmpty)
  #expect(Set(authors.map(\.email)).count == authors.count)
  #expect(authors.contains { $0.avatar?.hasPrefix("/api/git/avatar/") == true })
  #expect(authors.contains { $0.avatar == nil })
  #expect(authors.allSatisfy { !$0.tone.isEmpty })
  #expect(try cases().graph.rows.contains { $0.author.avatar != nil })
}

@Test func asksTheServerForASearchAuthorsAndFocus() {
  var filters = GitHistoryFilters()

  filters.query = " cake "
  filters.authors = ["chell@aperture.example"]
  filters.focus = ["main"]
  filters.hideOthers = true

  #expect(
    filters.pairs.map { "\($0.0)=\($0.1)" } == [
      "query=cake", "author=chell@aperture.example", "focus=main", "others=hide",
    ])
}

@Test func readsTheBranchesAndWhereTheyreCheckedOut() throws {
  let refs = try cases().refs.refs

  #expect(refs.first?.current == true)
  #expect(refs.first { $0.name == "main" }?.worktree != nil)
}

@Test func readsWhatAnActionWouldLoseAndStopOn() throws {
  let previews = try cases().previews

  #expect(previews.rebase.conflicts == ["src/greeting.ts"])
  #expect(previews.rebase.lost.count == 1)
  #expect(previews.rebase.confirm == "confirm-token")
  #expect(previews.deleteBranch.undoable)
}

@Test func sendsAnAlternativeBackAsItCame() throws {
  let pull = try cases().previews.pull
  let sent = try #require(try raw()["previews"]?["pull"]?["alternatives"]?.array)

  #expect(!pull.alternatives.isEmpty)
  #expect(pull.alternatives.map(\.label) == sent.map { $0["label"]?.string })

  for (alternative, raw) in zip(pull.alternatives, sent) {
    let encoded = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(alternative.action))

    #expect(encoded == raw["action"])
  }
}

@Test func readsEachWayAnActionEnds() throws {
  let results = try cases().results

  #expect(results.done == .done(message: "Committed TEST-431: Add the banner.", undo: "undo-id"))
  guard case .refused("agent-running", _) = results.refused else {
    Issue.record("An agent's refusal reads as \(results.refused)")
    return
  }
  guard case .stopped(_, let operation) = results.stopped else {
    Issue.record("A stopped rebase reads as \(results.stopped)")
    return
  }
  #expect(operation.conflicts == ["src/greeting.ts"])
  guard case .failed(let message, let output) = results.failed else {
    Issue.record("A failure reads as \(results.failed)")
    return
  }
  #expect(message.hasPrefix("Git refused: "))
  #expect(!output.isEmpty)
}

@Test func readsTheConversationAsked() throws {
  #expect(try cases().ask.key == "TEST-431")
}

@Test func readsWhichOfAMessagesIdsNameACommit() throws {
  let resolve = try cases().resolve
  let hashes = resolve.request.hashes
  let (short, whole, unknown) = (hashes[0], hashes[1], hashes[2])

  #expect(resolve.answer.commits[short]?.commit?.short == short)
  #expect(resolve.answer.commits[whole]?.commit?.id == whole)
  #expect(resolve.answer.commits[unknown]?.state == "missing")
  #expect(resolve.answer.commits[unknown]?.commit == nil)
}

@Test func asksVisorToExplainACommitAsTheServerReadsIt() throws {
  let explain = try #require(try raw()["explain"]?["request"])
  let commit = try #require(explain["commit"]?.string)
  let sent = try JSONDecoder().decode(
    JSONValue.self, from: JSONEncoder().encode(GitAskBody(intent: .explain, commit: commit)))

  #expect(sent == explain)
}

@Test func findsTheIdsAMessageMayNameCommitsBy() {
  #expect(
    CommitMentions.candidates("Fixed in 81458c8 and `81458c8`, maybe 2026112, not deadbee.") == ["81458c8", "2026112"])
}
