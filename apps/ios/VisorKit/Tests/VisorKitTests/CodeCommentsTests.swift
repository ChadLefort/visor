import Foundation
import Testing

@testable import VisorKit

private struct ThreadCase: Decodable {
  let name: String
  let threads: [CodeThread]
  let order: [String]
  let resolvable: [String]
}

@Test func ordersThreadsDownTheFile() throws {
  let cases = try sharedFixture("apps/app/src/web/code/phone-comments.fixtures.json", as: [ThreadCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    #expect(item.threads.ordered().map(\.id) == item.order, "\(item.name)")
    #expect(item.threads.filter(\.canResolve).map(\.id) == item.resolvable, "\(item.name)")
  }
}
