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

@Test func outlineRailMathCentersVisibleTicksAndClampsBounds() {
  #expect(OutlineRailLayoutMath.railHeight(count: 3) == 72)
  #expect(OutlineRailLayoutMath.railHeight(count: 300) == 120)
  #expect(OutlineRailLayoutMath.maxScroll(count: 3, viewport: 72) == 0)
  #expect(OutlineRailLayoutMath.maxScroll(count: 300, viewport: 120) == 7080)

  #expect(OutlineRailLayoutMath.scrollCentering(index: 0, count: 300, viewport: 120) == 0)
  #expect(OutlineRailLayoutMath.scrollCentering(index: 2, count: 300, viewport: 120) == 0)
  #expect(OutlineRailLayoutMath.scrollCentering(index: 3, count: 300, viewport: 120) == 24)
  #expect(OutlineRailLayoutMath.scrollCentering(index: 299, count: 300, viewport: 120) == 7080)

  #expect(OutlineRailLayoutMath.visibleRange(scrollY: 0, viewport: 120, count: 300) == 0..<5)
  #expect(OutlineRailLayoutMath.visibleRange(scrollY: 12, viewport: 120, count: 300) == 0..<6)
  #expect(OutlineRailLayoutMath.visibleRange(scrollY: 7080, viewport: 120, count: 300) == 295..<300)

  #expect(OutlineRailLayoutMath.tickIndex(atY: 0, scrollY: 24, count: 300) == 1)
  #expect(OutlineRailLayoutMath.tickIndex(atY: 23.9, scrollY: 24, count: 300) == 1)
  #expect(OutlineRailLayoutMath.tickIndex(atY: 24, scrollY: 24, count: 300) == 2)
  #expect(OutlineRailLayoutMath.tickIndex(atY: -1, scrollY: 0, count: 300) == nil)
  #expect(OutlineRailLayoutMath.tickIndex(atY: 100, scrollY: 0, count: 2) == nil)

  #expect(OutlineRailLayoutMath.trailingInset(pane: 1000, column: 760, minInset: 4, maxInset: 16) == 16)
  #expect(OutlineRailLayoutMath.trailingInset(pane: 800, column: 760, minInset: 4, maxInset: 16) == 4)
  #expect(OutlineRailLayoutMath.trailingInset(pane: 840, column: 760, minInset: 4, maxInset: 16) == 8)

  let marks = [
    OutlineMark(id: "first", kind: .owner, label: "User: first"),
    OutlineMark(id: "mid", kind: .stage, label: "Workflow: mid"),
    OutlineMark(id: "last", kind: .owner, label: "User: last"),
  ]

  #expect(OutlineRailLayoutMath.activeMarkID(in: marks, atLatest: true, readingMark: "first") == "last")
  #expect(OutlineRailLayoutMath.activeMarkID(in: marks, atLatest: false, readingMark: "mid") == "mid")
  #expect(OutlineRailLayoutMath.activeMarkID(in: marks, atLatest: false, readingMark: nil) == "first")
}
