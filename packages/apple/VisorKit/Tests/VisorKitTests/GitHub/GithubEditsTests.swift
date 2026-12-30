import Foundation
import Testing

@testable import VisorKit

private struct ReviewerCase: Decodable {
  let name: String
  let author: String
  let reviewers: [GithubReviewer]
  let chosen: Set<String>
  let taken: Set<String>
}

@Test(arguments: try sharedFixture("packages/shared/src/github/reviewers.fixtures.json", as: [ReviewerCase].self))
private func offersBackOnlyPeopleStillAskedToReview(_ item: ReviewerCase) {
  let choices = GithubReviewer.choices(item.reviewers, author: item.author)

  #expect(choices.chosen == item.chosen, "\(item.name)")
  #expect(choices.taken == item.taken, "\(item.name)")
}

@Test func sendsAFileCommentAsAOneLineRange() throws {
  let comment = GithubReviewComment(path: "a.ts", side: .old, line: 4, body: "Why?")
  let sent = try JSONSerialization.jsonObject(with: JSONEncoder().encode(comment)) as? [String: AnyHashable]

  #expect(sent == ["path": "a.ts", "side": "old", "start": 4, "end": 4, "body": "Why?"])
}

@Test func commentsOnARemovedLineByItsOldNumber() {
  let removed = PatchFile.Line(kind: .removed, text: "x", old: 9, new: nil)
  let kept = PatchFile.Line(kind: .context, text: "y", old: 9, new: 12)

  #expect(GithubReviewComment.place(of: removed).map { [$0.side.rawValue: $0.line] } == ["old": 9])
  #expect(GithubReviewComment.place(of: kept).map { [$0.side.rawValue: $0.line] } == ["new": 12])
}

@Test func placesAThreadOnTheSideItWasWrittenOn() throws {
  func thread(_ side: String, _ line: Int) throws -> GithubThread {
    try decoded(
      #"{"id":"t","path":"a.ts","side":"\#(side)","line":\#(line),"resolved":false,"outdated":false,"resolvable":true,"unresolvable":false,"replyable":true,"comments":[]}"#,
      as: GithubThread.self)
  }
  let removed = PatchFile.Line(kind: .removed, text: "x", old: 9, new: nil)
  let kept = PatchFile.Line(kind: .context, text: "y", old: 9, new: 12)

  #expect(try thread("old", 9).sits(on: removed, in: "a.ts"))
  #expect(try !thread("new", 9).sits(on: kept, in: "a.ts"))
  #expect(try thread("new", 12).sits(on: kept, in: "a.ts"))
  #expect(try !thread("old", 9).sits(on: removed, in: "b.ts"))
}
