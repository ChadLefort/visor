import Foundation
import Testing

@testable import VisorKit

private struct NoticeCase: Decodable {
  struct Board: Decodable {
    let tickets: [Ticket]
    let clearedNotices: [String]
  }

  let name: String
  let now: String
  let dashboard: Board
  let notices: [TaskNotice]
}

@Test func listsTheNoticesTheDesktopsBellDoes() throws {
  let cases = try sharedFixture("packages/shared/src/notifications/notices.fixtures.json", as: [NoticeCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    let now = try #require(ISO8601.date(item.now))
    let notices = TaskNotice.pending(item.dashboard.tickets, cleared: Set(item.dashboard.clearedNotices), now: now)

    #expect(notices == item.notices, "\(item.name)")
  }
}
