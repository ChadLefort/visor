import VisorKit
import XCTest

final class GitTests: DemoTestCase {
  private struct Change: Decodable { let path: String }

  private struct Status: Decodable {
    struct Operation: Decodable {}

    let operation: Operation?
    let staged: [Change]
    let unstaged: [Change]
  }

  private struct Previewed: Decodable { let confirm: String? }

  private struct Outcome: Decodable {
    let outcome: String
    let message: String?
  }

  private struct Asked<Action: Encodable & Sendable>: Encodable, Sendable {
    let action: Action
    let confirm: String?
  }

  // oxlint-disable-next-line visor/comments -- the demo's shared TEST-431 worktree
  /// Both tests change TEST-431's worktree, so each starts from no stopped rebase, nothing staged and a change to
  /// index.html beside the demo's untracked src/banner.ts, whichever ran before it. A push stays pushed.
  override func setUp() async throws {
    try await super.setUp()

    let status: Status = try await DemoAPI.get("/api/git/status?key=TEST-431")

    if status.operation != nil {
      let aborted = try await act(["kind": "abort"])

      XCTAssertEqual(aborted.outcome, "done", aborted.message ?? "")
    }

    if !status.staged.isEmpty {
      let unstaged = try await act(GitAction.unstage(status.staged.map(\.path)))

      XCTAssertEqual(unstaged.outcome, "done", unstaged.message ?? "")
    }

    if !status.unstaged.contains(where: { $0.path == "index.html" }) { try await changeThePage() }
  }

  private func act(_ action: some Encodable & Sendable) async throws -> Outcome {
    let preview: Previewed = try await DemoAPI.post("/api/git/preview?key=TEST-431", action)

    return try await DemoAPI.post("/api/git/action?key=TEST-431", Asked(action: action, confirm: preview.confirm))
  }

  private func changeThePage() async throws {
    let folder = try await worktree("TEST-431-add-greeting-banner")
    let page: CodeFile = try await DemoAPI.get(try codeFilePath("index.html", in: folder))
    let changed = CodeFileSave(
      folder: folder, path: "index.html", text: (page.text ?? "") + "<!-- GitTests -->\n", revision: page.revision,
      format: false)
    let _: CodeFile = try await DemoAPI.post("/api/code/file", changed)
  }

  private func openDirectory() {
    visit("visor://code")

    let directory = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-431'")).firstMatch

    XCTAssertTrue(directory.waitForExistence(timeout: 15))
    directory.tap()
  }

  func testChanges() throws {
    openDirectory()
    show("Changes")

    let branch = app.buttons["git-branch"]
    let page = app.buttons["unstaged:index.html"]
    let banner = app.buttons["unstaged:src/banner.ts"]

    XCTAssertTrue(branch.waitForExistence(timeout: 15), "No branch row")
    XCTAssertTrue(page.waitForExistence(timeout: 10), "The worktree lists no change to index.html")
    XCTAssertTrue(banner.exists, "The worktree lists no untracked src/banner.ts")

    branch.tap()

    let rebase = app.buttons["Rebase onto main"]

    XCTAssertTrue(rebase.waitForExistence(timeout: 5), "The branch menu has no Rebase onto main")
    XCTAssertFalse(rebase.isEnabled, "Rebase onto main is offered with nothing to rebase")
    app.buttons["Push"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Push to origin"].waitForExistence(timeout: 10), "Push didn't preview")
    app.buttons["Cancel"].firstMatch.tap()

    page.swipeLeft()
    app.buttons["Discard"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Discard changes"].waitForExistence(timeout: 10), "Discard didn't preview")
    app.buttons["git-confirm"].tap()
    XCTAssertTrue(page.waitForNonExistence(timeout: 10), "Discarding left the change")

    banner.swipeRight()
    app.buttons["Stage"].firstMatch.tap()
    XCTAssertTrue(
      app.buttons["staged:src/banner.ts"].waitForExistence(timeout: 10), "Swiping didn't stage the file")

    app.buttons["Git options"].firstMatch.tap()
    app.buttons["Commit…"].firstMatch.tap()
    app.typeText("TEST-431: Stage from the phone")
    app.buttons["Commit"].firstMatch.tap()

    let undo = app.descendants(matching: .any)["git-undo"].buttons["Undo"]

    XCTAssertTrue(undo.waitForExistence(timeout: 15), "Committing showed no undo")
    undo.tap()
    XCTAssertTrue(
      app.buttons["staged:src/banner.ts"].waitForExistence(timeout: 10), "Undo didn't bring the commit back")

    branch.tap()
    app.buttons["Push"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Push to origin"].waitForExistence(timeout: 10), "Push didn't preview")
    app.buttons["git-confirm"].tap()
    XCTAssertTrue(
      app.descendants(matching: .any)["git-undo"].waitForExistence(timeout: 15), "Pushing said nothing")

    let ask = app.buttons["Ask Visor to commit"].firstMatch

    XCTAssertTrue(ask.waitForExistence(timeout: 15), "The staged file offers no Ask Visor to commit")
    ask.tap()
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 20), "The chat Visor started didn't open")
  }

  // oxlint-disable-next-line visor/comments
  /// Rebasing TEST-431's branch onto TEST-433's, which changed the same greeting, stops on a conflict.
  func testConflict() async throws {
    struct Rebase: Encodable, Sendable {
      let kind = "rebase"
      let onto = "TEST-433-fix-sign-in-copy"
      let autostash = true
    }

    let rebased = try await act(Rebase())

    XCTAssertEqual(rebased.outcome, "stopped", rebased.message ?? "")

    visit("visor://chat/TEST-431")
    app.buttons["Git"].firstMatch.tap()

    let banner = app.descendants(matching: .any)["git-operation"]

    XCTAssertTrue(banner.waitForExistence(timeout: 30), "The chat's Git shows no stopped rebase")
    app.buttons["Abort"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Abort"].waitForExistence(timeout: 10))
    app.buttons["git-confirm"].tap()
    XCTAssertTrue(banner.waitForNonExistence(timeout: 15), "Abort left the rebase")
  }

  private func openCompare(showing label: String) -> Bool {
    let item = app.buttons[label]
    let menu = app.buttons["Against a commit…"]

    for _ in 0..<10 {
      app.buttons["More"].firstMatch.tap()

      if item.waitForExistence(timeout: 3) { return true }

      // oxlint-disable-next-line visor/comments -- a tap with no menu up lands on the diff
      // The menu closes itself when the page reports again, and a tap there would open a comment.
      if menu.exists { app.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.5)).tap() }
    }

    return false
  }

  func testCompareAgainstACommit() {
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-431"]
    app.launch()

    let git = app.buttons["Git"].firstMatch

    XCTAssertTrue(git.waitForExistence(timeout: 15))
    git.tap()
    show("Changes", in: "conversation-panel-tab")
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60))
    app.buttons["More"].firstMatch.tap()

    let against = app.buttons["Against a commit…"]

    XCTAssertTrue(against.waitForExistence(timeout: 5), "The compare menu has no Against a commit")
    against.tap()

    let commits = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'compare-commit:'"))

    XCTAssertTrue(commits.firstMatch.waitForExistence(timeout: 15), "The sheet lists no commits")

    let picked = commits.element(boundBy: 1)
    let short = String(picked.identifier.dropFirst("compare-commit:".count))

    picked.tap()
    XCTAssertTrue(openCompare(showing: "Against \(short)"), "The compare menu never named Against \(short)")
    app.buttons["Against \(short)"].tap()
    app.buttons["Files"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Files"].waitForExistence(timeout: 10), "No tree of the changed files")
    app.buttons["Close"].firstMatch.tap()

    show("History", in: "conversation-panel-tab")

    let row = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'")).element(boundBy: 2)
    let other = String(row.identifier.dropFirst("commit:".count))

    XCTAssertTrue(row.waitForExistence(timeout: 15))
    row.press(forDuration: 1)
    app.buttons["Compare with working tree"].tap()
    XCTAssertTrue(
      waitUntil(
        app.segmentedControls["conversation-panel-tab"].buttons.matching(
          NSPredicate(format: "label BEGINSWITH 'Changes'")
        ).firstMatch, "isSelected == true"))
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60))
    XCTAssertTrue(openCompare(showing: "Against \(other)"), "History's compare never named Against \(other)")
  }

  func testConversationPanel() {
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-431"]
    app.launch()

    let details = app.buttons["Details"].firstMatch
    let tabs = app.segmentedControls["conversation-panel-tab"]

    XCTAssertTrue(details.waitForExistence(timeout: 15))
    details.tap()
    XCTAssertTrue(tabs.waitForExistence(timeout: 10))
    XCTAssertTrue(waitUntil(tabs.buttons["Details"], "isSelected == true"))

    app.navigationBars.buttons.firstMatch.tap()
    app.buttons["Git"].firstMatch.tap()
    XCTAssertTrue(
      waitUntil(
        tabs.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Changes'")).firstMatch, "isSelected == true"))
    show("Details", in: "conversation-panel-tab")
    XCTAssertTrue(waitUntil(tabs.buttons["Details"], "isSelected == true"))
  }
}
