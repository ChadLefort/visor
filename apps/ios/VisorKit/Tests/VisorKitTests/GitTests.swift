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
  let commitMessage: CommitMessage
  let resolve: Resolve
}

private struct CommitMessage: Decodable {
  struct Request: Decodable {
    let provider: String
    let modelId: String
  }

  let request: Request
  let answer: GitCommitMessage
}

private struct Resolve: Decodable {
  struct Request: Decodable { let hashes: [String] }

  let request: Request
  let answer: GitResolved
}

private let fixturePath = "packages/shared/src/git.fixtures.json"

private func cases() throws -> GitCases { try sharedFixture(fixturePath) }

private func raw() throws -> JSONValue { try sharedFixture(fixturePath) }

@Test func decodesGitFixtures() throws {
  let fixtures = try cases()

  #expect(fixtures.status.branch != nil)
  #expect(fixtures.status.operation == nil)
  #expect(fixtures.status.unstaged.contains { $0.counts == nil })
  #expect(fixtures.stoppedStatus.branch == nil)
  #expect(fixtures.stoppedStatus.operation?.kind == "rebase")
  #expect(!fixtures.graph.rows.isEmpty)
  #expect(fixtures.graph.rows.flatMap(\.segments).allSatisfy { $0.half != .unknown })
  #expect(fixtures.graphs.search.search != nil)
  #expect(fixtures.graphs.focus.rows.contains { $0.dim })
  #expect(fixtures.graphs.author.rows.allSatisfy { $0.segments.isEmpty && !$0.dim })
  #expect(!fixtures.authors.authors.isEmpty)
  #expect(!fixtures.refs.refs.isEmpty)
  #expect(fixtures.previews.rebase.confirm != nil)
  #expect(fixtures.previews.deleteBranch.undoable)
  #expect(!fixtures.ask.key.isEmpty)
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
  guard case .refused(.agentRunning, _) = results.refused else {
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

@Test func keepsUnknownGitPillKindsAndRefusalReasonsForwardCompatible() throws {
  let pill = try JSONDecoder().decode(GitPill.self, from: Data(#"{"kind":"stash","name":"stash@{0}"}"#.utf8))
  let refused = try JSONDecoder().decode(
    GitActionResult.self, from: Data(#"{"outcome":"refused","reason":"policy","message":"Blocked."}"#.utf8))

  #expect(pill.kind == .unknown("stash"))
  #expect(refused == .refused(reason: .unknown("policy"), message: "Blocked."))
}

@Test func encodesAndDecodesCommitMessageWireTypes() throws {
  let commitFixture = try cases().commitMessage
  let rawRequest = try #require(try raw()["commitMessage"]?["request"])

  let empty = try JSONDecoder().decode(
    JSONValue.self, from: JSONEncoder().encode(GitCommitMessageRequest(model: nil)))

  #expect(empty == .object([:]))

  let model = ModelReference(provider: commitFixture.request.provider, modelId: commitFixture.request.modelId)
  let chosen = try JSONDecoder().decode(
    JSONValue.self, from: JSONEncoder().encode(GitCommitMessageRequest(model: model)))

  #expect(chosen == rawRequest)
  #expect(!commitFixture.answer.message.isEmpty)
}

private struct ModelReferenceCases: Decodable {
  struct Valid: Decodable {
    let raw: String
    let provider: String
    let modelId: String
  }

  let valid: [Valid]
  let invalid: [String]
}

@Test func parsesAndValidatesModelReferences() throws {
  let fixtures: ModelReferenceCases = try sharedFixture("packages/shared/src/models/model-reference.fixtures.json")

  try #require(!fixtures.valid.isEmpty)
  try #require(!fixtures.invalid.isEmpty)

  for item in fixtures.valid {
    let parsed = try #require(ModelReference(rawValue: item.raw), "\(item.raw)")

    #expect(parsed == ModelReference(provider: item.provider, modelId: item.modelId))
    #expect(parsed.rawValue == item.raw)
  }

  for bad in fixtures.invalid {
    #expect(ModelReference(rawValue: bad) == nil, "Expected \(bad) to fail")
  }
}

extension StubbedNetworkTests {
  @Test func requestsAGeneratedCommitMessageWithOptionalModel() async throws {
    StubProtocol.handler = nil
    defer { StubProtocol.handler = nil }

    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [StubProtocol.self]

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://visor.example.com"))),
      cookie: nil, configuration: configuration)
    let commitFixture = try cases().commitMessage
    let rawRequest = try #require(try raw()["commitMessage"]?["request"])
    let rawAnswer = try #require(try raw()["commitMessage"]?["answer"])
    let answerBody = String(decoding: try JSONEncoder().encode(rawAnswer), as: UTF8.self)

    StubProtocol.answer = (200, [:], answerBody)

    let model = ModelReference(provider: commitFixture.request.provider, modelId: commitFixture.request.modelId)
    let generated = try await client.gitCommitMessage(.folder("/work/repo"), model: model)

    #expect(generated == commitFixture.answer)
    #expect(StubProtocol.seen?.httpMethod == "POST")
    #expect(
      StubProtocol.seen?.url?.absoluteString
        == "https://visor.example.com/api/git/commit-message?folder=%2Fwork%2Frepo")

    let body = try JSONDecoder().decode(JSONValue.self, from: try #require(StubProtocol.seenBody))

    #expect(body == rawRequest)
  }
}
