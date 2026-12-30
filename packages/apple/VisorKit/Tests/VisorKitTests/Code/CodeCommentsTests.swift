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

@Test func aCommentOnADiffSitsOnTheLineItWasWrittenOn() {
  let removed = PatchFile.Line(kind: .removed, text: "let a = 1", old: 4, new: nil)
  let added = PatchFile.Line(kind: .added, text: "let a = 2", old: nil, new: 4)
  let onOld = CodeCommentDraft(on: removed, of: "a.swift", in: "/repo", comparing: "branch")
  let onNew = CodeCommentDraft(on: added, of: "a.swift", in: "/repo", comparing: "branch")

  #expect(onOld?.oldSide == "branch")
  #expect(onNew?.scope == "branch")
  #expect(onNew?.oldSide == nil)
  #expect(onOld?.spot.sits(on: removed) == true)
  #expect(onOld?.spot.sits(on: added) == false)
  #expect(onNew?.spot.sits(on: added) == true)
}
