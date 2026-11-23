import Foundation
import Testing

@testable import VisorKit

private struct BacklogCase: Decodable {
  let name: String
  let board: JiraBoard
  let backlog: String?
}

@Test func findsTheBacklogColumnAsTheWebDoes() throws {
  let cases = try sharedFixture("packages/shared/src/jira-backlog.fixtures.json", as: [BacklogCase].self)

  try #require(!cases.isEmpty)

  for item in cases { #expect(item.board.backlogColumn == item.backlog, "\(item.name)") }
}

@Test func laysTheDemoBoardOutInItsColumns() throws {
  let board = try #require(JiraBoards(fixture("jira-settings.json")).board(chosen: 0))
  let issues: [JiraIssue] = try fixture("jira-board.json")

  // Done and Won't Do are mapped off the board, so its Done column leaves with them.
  #expect(
    board.shownColumns.map(\.name) == ["Backlog", "To Do", "In Progress", "Code Review", "QA", "Ready to Release"])
  #expect(board.backlogColumn == "Backlog")
  #expect(board.column(of: try #require(issues.first { $0.key == "TEST-415" })) == "In Progress")
  #expect(issues.filter { board.column(of: $0) == "Code Review" }.map(\.key) == ["TEST-412", "TEST-450"])
}

@Test func savesTheDefaultBoardAsZeroAndAnotherByItsId() throws {
  let json =
    #"{"settings":{"jiraBoard":{"id":1,"name":"Sprint","columns":[],"stages":{}},"jiraBoards":[{"id":7,"name":"Ops","columns":[],"stages":{}}]},"revision":1}"#
  let saved = try JiraBoards(JSONDecoder().decode(SettingsSnapshot.self, from: Data(json.utf8)))

  #expect(saved.boards.map(saved.choice(of:)) == [0, 7])
  #expect(saved.board(chosen: 7)?.name == "Ops")
  #expect(saved.board(chosen: 0)?.name == "Sprint")
  // A board removed from Settings since it was chosen.
  #expect(saved.board(chosen: 3)?.name == "Sprint")
}

@Test func showsOnlySubtasksThatLeftTheirParentsColumn() throws {
  let board = try #require(JiraBoards(fixture("jira-settings.json")).board(chosen: 0))
  let issues: [JiraIssue] = try fixture("jira-board.json")
  let subtasks: [JiraIssue] = try fixture("jira-subtasks.json")

  // TEST-452 is Ready for QA, in Code Review with its parent, so it counts on the parent's card.
  #expect(board.subtaskCards(issues: issues, subtasks: subtasks).map(\.key) == ["TEST-453", "TEST-454", "TEST-455"])
  #expect(subtasks.first?.parent?.key == "TEST-450")
}

@Test func readsAStatusesStageFromTheBoardThenItsName() throws {
  let board = try #require(JiraBoards(fixture("jira-settings.json")).board(chosen: 0))

  #expect(board.stage(status: "In QA", category: nil) == "testing")
  #expect(board.stage(status: "Ready for QA", category: nil) == "review")
  #expect(board.stage(status: "Won't Do", category: nil) == "stopped")
  #expect(board.stage(status: "Triage", category: "indeterminate") == "building")
  #expect(board.stage(status: "Triage", category: nil) == "new")
}

@Test func decodesTheDemoIssueAndItsMoves() throws {
  let detail: JiraIssueDetail = try fixture("jira-issue.json")
  let moves: [JiraTransition] = try fixture("jira-transitions.json")

  #expect(detail.issue.key == "TEST-415")
  #expect(detail.issue.assignee?.name == "Chell Johnson")
  #expect(detail.issue.statusCategory == nil)
  #expect(detail.viewer == "demo-chell")
  #expect(detail.reporter?.name == "Caroline Hayes")
  #expect(detail.comments.map(\.body) == ["Designs are linked in the epic."])
  #expect(detail.labels == ["web"])
  #expect(moves.map(\.status).contains("Code Review"))
}

@Test func groupsTheDemoPullRequestsByRepository() throws {
  let pulls: GithubPulls = try fixture("github-pulls.json")
  let groups = GithubPulls.byRepository(pulls.authored)

  #expect(pulls.login == "cjohnson")
  #expect(groups.map(\.repository) == ["aperture/test-chambers", "aperture/gel-mobile"])
  #expect(groups.first?.pulls.map(\.number) == [121, 124, 118])
  #expect(pulls.authored.first { $0.number == 118 }?.stage == "new")
  #expect(pulls.authored.first { $0.number == 124 }?.statusLabel == "Approved")
  #expect(pulls.reviewing.count == 1)
}

@Test func decodesTheDemoPullAndOrdersItsChecks() throws {
  let detail: GithubPullDetail = try fixture("github-pull.json")
  let groups = GithubCheck.byWorkflow(detail.checks)

  #expect(detail.pull.checks == .failed)
  #expect(groups.map(\.workflow) == ["CI", "Other checks"])
  #expect(groups.first?.checks.map(\.name) == ["verify", "e2e"])
  #expect(detail.reviewers.map(\.state) == [.requested, .requested, .commented])
  #expect(detail.reviewers.first { $0.team != nil }?.id == "team:frontend")
  #expect(detail.stack?.pulls.map(\.position) == [1, 2, 3])
  #expect(detail.threads.first?.path == "src/cart/saved.ts")
}

@Test func splitsThePullRequestsPatchIntoFiles() throws {
  nonisolated struct Diff: Decodable { let patch: String }

  let files = PatchFile.parse(try fixture("github-diff.json", as: Diff.self).patch)
  let saved = try #require(files.first)
  let lines = try #require(saved.hunks.first?.lines)

  #expect(files.map(\.path) == ["src/cart/saved.ts", "src/account/AccountPage.tsx"])
  #expect(files.map(\.added) == [5, 1])
  #expect(files.map(\.removed) == [1, 0])
  #expect(saved.hunks.first?.header == "@@ -1,5 +1,9 @@")
  #expect(lines.map(\.kind).prefix(4) == [.context, .context, .removed, .added])
  #expect(lines.map(\.new).prefix(4) == [1, 2, nil, 3])
  #expect(files.last?.hunks.first?.lines.last?.new == 15)
}

@Test func readsTheDemoRunAndItsJobLogByStep() throws {
  let run: GithubRunDetail = try fixture("github-run.json")
  let log: GithubJobLog = try fixture("github-job-log.json")
  let sections = log.sections

  #expect(run.failed)
  #expect(run.jobs.first?.steps.last?.state == .failed)
  #expect(sections.map(\.step) == ["Set up job", "Test"])
}

@Test func laysTheServersRunsOverTheText() throws {
  let highlight: CodeHighlight = try fixture("code-highlight.json")
  let comment = "  // Expired carts stay hidden 🙂 for now."
  let first = try #require(highlight.tokens(line: 0, text: "import { readCart } from './cart';"))
  let commented = try #require(highlight.tokens(line: 3, text: comment))

  #expect(highlight.language == "typescript")
  #expect(highlight.lines.count == 6)
  #expect(highlight.foreground == "#abb2bf")
  #expect(first.first == CodeHighlight.Token(text: "import", color: "#C678DD", style: 0))
  #expect(first.map(\.text).joined() == "import { readCart } from './cart';")
  // The emoji is two UTF-16 units, as the server counted it, so the runs still land on the text.
  #expect(commented.map(\.text).joined() == comment)
  #expect(commented.last { $0.text.contains("Expired") }?.italic == true)
  // Text the answer doesn't cover stays plain, and a line it doesn't have is nil.
  #expect(highlight.tokens(line: 1, text: "added later") == [.init(text: "added later", color: "#abb2bf", style: 0)])
  #expect(highlight.tokens(line: 9, text: "x") == nil)
}

private struct StackEntriesCase: Decodable {
  struct Entry: Decodable, Equatable {
    var pull: Int?
    var stack: Int?
    var size: Int?
    var pulls: [Int]?
    var checks: String?
    var attention: Bool?
  }

  let name: String
  let pulls: [GithubPull]
  let entries: [Entry]
}

@Test func gathersStacksAsTheWebDoes() throws {
  let file = try sharedFixture(
    "apps/app/src/web/github/stack-entries.fixtures.json", as: [String: [StackEntriesCase]].self)
  let cases = try #require(file["cases"])

  try #require(!cases.isEmpty)

  for item in cases {
    let entries = GithubPulls.entries(item.pulls).map { entry -> StackEntriesCase.Entry in
      switch entry {
      case .pull(let pull): .init(pull: pull.number)
      case .stack(let stack):
        .init(
          stack: stack.number, size: stack.size, pulls: stack.pulls.map(\.number), checks: stack.checks.rawValue,
          attention: stack.attention)
      }
    }

    #expect(entries == item.entries, "\(item.name)")
  }
}

@Test func writesPullNumbersAsGitHubDoesNotAsCounts() {
  #expect(1387.issueReference == "#1387")
}

@Test func badgesOnlyAReviewThatWasAskedFor() {
  #expect(PullReview.approved.badge?.label == "Approved")
  #expect(PullReview.none.badge == nil)
}
