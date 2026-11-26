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
  let route = Contract.shared.git.routes.commitMessage

  #expect(route.method == "POST")
  #expect(route.path == "/api/git/commit-message")

  let empty = try JSONDecoder().decode(
    JSONValue.self, from: JSONEncoder().encode(GitCommitMessageRequest(model: nil)))

  #expect(empty == .object([:]))

  let model = ModelReference(provider: "anthropic", modelId: "claude-sonnet-4-6")
  let chosen = try JSONDecoder().decode(
    JSONValue.self, from: JSONEncoder().encode(GitCommitMessageRequest(model: model)))

  #expect(chosen == .object(["provider": .string("anthropic"), "modelId": .string("claude-sonnet-4-6")]))

  let answer = try JSONDecoder().decode(
    GitCommitMessage.self, from: Data(#"{"message":"Add greeting banner","truncated":true}"#.utf8))

  #expect(answer == GitCommitMessage(message: "Add greeting banner", truncated: true))
}

@Test func parsesAndValidatesModelReferences() throws {
  let standard = try #require(ModelReference(rawValue: "anthropic/claude-sonnet-4-6"))
  let nested = try #require(ModelReference(rawValue: "openrouter/google/gemini-2.5-flash"))
  let colon = try #require(ModelReference(rawValue: "bedrock/claude-v1:0"))

  #expect(standard == ModelReference(provider: "anthropic", modelId: "claude-sonnet-4-6"))
  #expect(standard.rawValue == "anthropic/claude-sonnet-4-6")
  #expect(nested == ModelReference(provider: "openrouter", modelId: "google/gemini-2.5-flash"))
  #expect(colon == ModelReference(provider: "bedrock", modelId: "claude-v1:0"))

  for bad in ["", "anthropic", "anthropic/", "/claude", " anthropic/claude", "anthropic/claude ", "a/b\n"] {
    #expect(ModelReference(rawValue: bad) == nil, "Expected \(bad) to fail")
  }
}

private final class GitStubProtocol: URLProtocol, @unchecked Sendable {
  nonisolated(unsafe) static var answer: (status: Int, body: String) = (200, "{}")
  nonisolated(unsafe) static var seen: URLRequest?
  nonisolated(unsafe) static var seenBody: Data?

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    Self.seen = request
    Self.seenBody = request.httpBody ?? request.httpBodyStream.map(Self.drain)

    guard let url = request.url,
      let response = HTTPURLResponse(
        url: url, statusCode: Self.answer.status, httpVersion: "HTTP/1.1", headerFields: nil)
    else {
      client?.urlProtocol(self, didFailWithError: URLError(.badURL))

      return
    }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(Self.answer.body.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}

  private static func drain(_ stream: InputStream) -> Data {
    stream.open()
    defer { stream.close() }

    var data = Data()
    var buffer = [UInt8](repeating: 0, count: 1024)

    while stream.hasBytesAvailable {
      let read = stream.read(&buffer, maxLength: buffer.count)

      if read > 0 { data.append(buffer, count: read) } else { break }
    }

    return data
  }
}

@Suite(.serialized) struct GitCommitMessageClientTests {
  @Test func requestsAGeneratedCommitMessageWithOptionalModel() async throws {
    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [GitStubProtocol.self]

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://visor.example.com"))),
      cookie: nil, configuration: configuration)

    GitStubProtocol.answer = (200, #"{"message":"Add greeting banner","truncated":false}"#)

    let model = ModelReference(provider: "anthropic", modelId: "claude-sonnet-4-6")
    let generated = try await client.gitCommitMessage(.folder("/work/repo"), model: model)

    #expect(generated == GitCommitMessage(message: "Add greeting banner", truncated: false))
    #expect(GitStubProtocol.seen?.httpMethod == "POST")
    #expect(
      GitStubProtocol.seen?.url?.absoluteString
        == "https://visor.example.com/api/git/commit-message?folder=%2Fwork%2Frepo")

    let body = try JSONDecoder().decode(JSONValue.self, from: try #require(GitStubProtocol.seenBody))

    #expect(body == .object(["provider": .string("anthropic"), "modelId": .string("claude-sonnet-4-6")]))
  }
}
