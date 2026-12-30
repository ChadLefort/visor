import Foundation
import Testing
import VisorKit

@testable import Visor

@Suite(.serialized)
struct MentionSearchTests {
  @Test func theListShowsWhatItHasWhileAnotherInstanceNeverAnswers() async throws {
    let answer: StubVisor.Answer = { request in
      switch request.url?.path() {
      case let path? where path.hasSuffix("/remote-chats"): nil
      case "/api/agent-definitions": (200, #"[{"name":"Reviewer","description":"Reviews a change"}]"#)
      default: (404, #"{"error":"Not here."}"#)
      }
    }
    let client = try StubVisor.client("http://fixture.invalid", answer: answer)
    _ = try StubVisor.client("https://studio.invalid", answer: answer)
    let app = AppModel(showing: client)
    defer {
      app.live.follow(nil, surfaces: false, arrived: { _ in }, signedOut: {})
      app.group.forget()
    }

    let search = MentionSearch()

    await search.search(
      "", app: app, client: client, instances: [LinkMember(url: "https://studio.invalid", name: "Studio")],
      directory: nil, ticket: "TEST-428")

    #expect(search.options.contains { $0.token == "studio" })
    #expect(search.options.contains { $0.token == MentionRules.shared.newAgent })

    for _ in 0..<100 where !search.options.contains(where: { $0.token == "reviewer" }) {
      try await Task.sleep(for: .milliseconds(20))
    }

    #expect(search.options.contains { $0.token == "reviewer" })
  }
}
