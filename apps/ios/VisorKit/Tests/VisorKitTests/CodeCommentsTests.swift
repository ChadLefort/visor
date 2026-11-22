import Foundation
import Testing

@testable import VisorKit

private struct ThreadCase: Decodable {
  let name: String
  let threads: [CodeThread]
  let order: [String]
  let labels: [String: String]
  let replyable: [String]
}

@Test func ordersAndNamesThreadsLikeTypeScript() throws {
  let cases = try sharedFixture("apps/app/src/web/code/phone-comments.fixtures.json", as: [ThreadCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    #expect(item.threads.ordered().map(\.id) == item.order, "\(item.name)")
    #expect(Dictionary(uniqueKeysWithValues: item.threads.map { ($0.id, $0.label) }) == item.labels, "\(item.name)")
    #expect(Set(item.threads.filter(\.takesReply).map(\.id)) == Set(item.replyable), "\(item.name)")
  }
}

@Test func onlyTheAgentsOpenCommentsResolve() throws {
  let cases = try sharedFixture("apps/app/src/web/code/phone-comments.fixtures.json", as: [ThreadCase].self)
  let threads = try #require(cases.first).threads

  #expect(threads.filter(\.canResolve).map(\.id) == ["a2"])
  #expect(threads.open == 4)
  #expect(threads.first { $0.id == "s1" }?.count == 3)
}

@Test func namesADraftsLines() throws {
  let draft = try JSONDecoder().decode(
    CodeCommentDraft.self,
    from: Data(#"{"folder":"/repo","path":"src/a.ts","first":2,"last":4,"text":"a\nb\nc","note":""}"#.utf8))

  #expect(draft.label == "src/a.ts:2-4")
}
