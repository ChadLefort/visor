import Foundation
import Testing

@testable import VisorKit

private func detail(reviewers: String, body: String = "") throws -> GithubPullDetail {
  try JSONDecoder().decode(
    GithubPullDetail.self,
    from: Data(
      #"{"pull":{"repository":"octo/app","number":7,"title":"Add email","url":"https://github.com/octo/app/pull/7","author":"ada","draft":false,"state":"open","branch":"email","base":"main","additions":3,"deletions":1,"review":"none","mergeable":"mergeable","checks":"passed","labels":[],"updatedAt":"2026-11-01T00:00:00Z","stage":"review","statusLabel":"Open"},"reviewers":\#(reviewers),"viewer":"ada","body":"\#(body)","checks":[],"comments":[],"threads":[]}"#
        .utf8))
}

private func review(patch: String) throws -> GithubPullReview {
  try JSONDecoder().decode(
    GithubPullReview.self,
    from: Data(
      #"{"hotSpots":[{"path":"db/0004 users.sql","additions":40,"deletions":0,"commits":0,"reasons":["migration"]}],"patch":"\#(patch)","truncated":false}"#
        .utf8))
}

@Test func offersBackOnlyPeopleStillAskedToReview() throws {
  let choices = try detail(
    reviewers:
      #"[{"login":"bo","state":"requested"},{"login":"cy","state":"approved"},{"login":"core","state":"requested","team":"core"}]"#
  ).reviewerChoices

  #expect(choices.chosen == ["bo"])
  #expect(choices.taken == ["ada", "cy", "core"])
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
    try JSONDecoder().decode(
      GithubThread.self,
      from: Data(
        #"{"id":"t","path":"a.ts","side":"\#(side)","line":\#(line),"resolved":false,"outdated":false,"comments":[]}"#
          .utf8))
  }
  let removed = PatchFile.Line(kind: .removed, text: "x", old: 9, new: nil)
  let kept = PatchFile.Line(kind: .context, text: "y", old: 9, new: 12)

  #expect(try thread("old", 9).sits(on: removed, in: "a.ts"))
  #expect(try !thread("new", 9).sits(on: kept, in: "a.ts"))
  #expect(try thread("new", 12).sits(on: kept, in: "a.ts"))
  #expect(try !thread("old", 9).sits(on: removed, in: "b.ts"))
}

@Test func startsAGuidedReviewLinkedToThePull() throws {
  let chat = PullChat.chat(
    try detail(reviewers: "[]"), review: try review(patch: "+x"), guided: true, folder: "/code/app")

  #expect(chat.content.hasPrefix("Guided review of #7 Add email"))
  #expect(chat.folder == "/code/app")
  #expect(chat.context?.contains("/github/octo/app/pull/7?tab=files&file=db%2F0004%20users.sql") == true)
  #expect(chat.context?.contains("Answer the first message with a guided review") == true)
}

@Test func cutsTheContextToWhatAMessageHolds() throws {
  let long = String(repeating: "+line\\n", count: 5000)
  let context = try #require(
    PullChat.chat(try detail(reviewers: "[]"), review: review(patch: long), guided: false, folder: nil).context)

  #expect(context.utf16.count == 20000)
}

@Test func startsInTheOneProjectNamedForTheRepository() {
  let projects = [Project(path: "/code/app"), Project(path: "/work/app"), Project(path: "/code/site")]

  #expect(PullChat.folder("octo/site", in: projects) == "/code/site")
  #expect(PullChat.folder("octo/app", in: projects) == nil)
  #expect(PullChat.folder("octo/api", in: projects) == nil)
}
