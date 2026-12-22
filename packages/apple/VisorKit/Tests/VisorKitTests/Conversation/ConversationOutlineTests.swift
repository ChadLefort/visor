import Foundation
import Testing

@testable import VisorKit

private struct OutlineCase: Decodable {
  struct Mark: Decodable, Equatable {
    let index: Int
    let kind: String
    let label: String
  }

  let name: String
  let messages: [Message]
  let stages: [TicketStage]
  let outline: [Mark]
}

@Test func outlinesAConversationAsTheWebsRailDoes() throws {
  let cases = try sharedFixture("apps/app/src/web/conversation/outline.fixtures.json", as: [OutlineCase].self)

  try #require(!cases.isEmpty)

  for item in cases {
    let ids = item.messages.map(\.id)
    let marks = ConversationOutline.marks(item.messages.map(TimelineItem.message), stages: item.stages).map { mark in
      OutlineCase.Mark(
        index: ids.firstIndex(of: mark.id) ?? -1, kind: mark.kind == .stage ? "stage" : "user", label: mark.label)
    }

    #expect(marks == item.outline, "\(item.name)")
  }
}
