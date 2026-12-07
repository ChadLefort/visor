import XCTest

final class GitTests: DemoTestCase {
  private func openDirectory() {
    visit("visor://code")

    let directory = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-431'")).firstMatch

    XCTAssertTrue(directory.waitForExistence(timeout: 15))
    directory.tap()
  }

  private func rows(_ side: String) -> XCUIElementQuery {
    app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH %@", "\(side):"))
  }

  func testChanges() throws {
    openDirectory()
    show("Changes")

    let branch = app.buttons["git-branch"]
    let unstaged = rows("unstaged").firstMatch

    XCTAssertTrue(branch.waitForExistence(timeout: 15), "No branch row")
    XCTAssertTrue(unstaged.waitForExistence(timeout: 10), "The demo's worktree lists no unstaged files")
    shot("git-ios-changes")

    branch.tap()

    let rebase = app.buttons["Rebase onto main"]

    XCTAssertTrue(rebase.waitForExistence(timeout: 5), "The branch menu has no Rebase onto main")
    XCTAssertFalse(rebase.isEnabled, "Rebase onto main is offered with nothing to rebase")
    shot("git-ios-branch-menu")
    app.buttons["Push"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Push to origin"].waitForExistence(timeout: 10), "Push didn't preview")
    shot("git-ios-preview")
    app.buttons["Cancel"].firstMatch.tap()

    let discarded = unstaged.identifier

    unstaged.swipeLeft()
    app.buttons["Discard"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Discard changes"].waitForExistence(timeout: 10), "Discard didn't preview")
    shot("git-ios-discard")
    // A file Git never saw goes to the Trash, so nothing is lost and its preview just runs.
    let throwAway = app.buttons["Throw away"].firstMatch

    (throwAway.exists ? throwAway : app.buttons["Run"].firstMatch).tap()
    XCTAssertTrue(app.buttons[discarded].waitForNonExistence(timeout: 10), "Discarding left the file")

    let next = rows("unstaged").firstMatch

    XCTAssertTrue(next.waitForExistence(timeout: 5))

    let path = String(next.identifier.dropFirst("unstaged:".count))

    next.swipeRight()
    if app.buttons["Stage"].waitForExistence(timeout: 2) { app.buttons["Stage"].tap() }
    XCTAssertTrue(app.buttons["staged:\(path)"].waitForExistence(timeout: 10), "Swiping didn't stage the file")
    shot("git-ios-staged")

    app.buttons["Git options"].firstMatch.tap()
    app.buttons["Commit…"].firstMatch.tap()
    app.typeText("TEST-431: Stage from the phone")
    shot("git-ios-commit")
    app.buttons["Commit"].firstMatch.tap()

    let undo = app.descendants(matching: .any)["git-undo"].buttons["Undo"]

    XCTAssertTrue(undo.waitForExistence(timeout: 15), "Committing showed no undo")
    shot("git-ios-undo")
    undo.tap()
    XCTAssertTrue(app.buttons["staged:\(path)"].waitForExistence(timeout: 10), "Undo didn't bring the commit back")

    branch.tap()
    app.buttons["Push"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Push to origin"].waitForExistence(timeout: 10), "Push didn't preview")
    shot("git-ios-push")
    app.buttons["git-confirm"].tap()
    XCTAssertTrue(
      app.descendants(matching: .any)["git-undo"].waitForExistence(timeout: 15), "Pushing said nothing")
  }

  // oxlint-disable-next-line visor/comments
  /// Rebasing TEST-431's branch onto TEST-433's, which changed the same greeting, stops on a conflict.
  func testConflict() async throws {
    struct Rebase: Encodable {
      let kind = "rebase"
      let onto = "TEST-433-fix-sign-in-copy"
      let autostash = true
    }

    struct Asked: Encodable {
      let action = Rebase()
      let confirm: String?
    }

    struct Previewed: Decodable { let confirm: String? }

    struct Outcome: Decodable {
      let outcome: String
      let message: String
    }

    let preview: Previewed = try await DemoAPI.post("/api/git/preview?key=TEST-431", Rebase())
    let rebased: Outcome = try await DemoAPI.post("/api/git/action?key=TEST-431", Asked(confirm: preview.confirm))

    XCTAssertEqual(rebased.outcome, "stopped", rebased.message)

    openDirectory()
    show("Changes")

    let banner = app.descendants(matching: .any)["git-operation"]

    XCTAssertTrue(banner.waitForExistence(timeout: 15), "A stopped rebase shows no banner")
    shot("git-ios-conflict")

    visit("visor://chat/TEST-431")
    app.buttons["Git"].firstMatch.tap()
    XCTAssertTrue(banner.waitForExistence(timeout: 30), "The chat's Git shows no stopped rebase")
    shot("git-ios-chat-conflict")
    app.buttons["Abort"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Abort"].waitForExistence(timeout: 10))
    app.buttons["git-confirm"].tap()
    XCTAssertTrue(banner.waitForNonExistence(timeout: 15), "Abort left the rebase")
  }

  func testFileDiff() {
    openDirectory()
    show("Changes")

    let changed = app.buttons.matching(
      NSPredicate(format: "identifier BEGINSWITH 'unstaged:' OR identifier BEGINSWITH 'staged:'")
    ).firstMatch

    XCTAssertTrue(changed.waitForExistence(timeout: 15), "The demo's worktree lists no changed files")
    changed.tap()
    XCTAssertTrue(
      app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The file's diff never said it's hosted")
    XCTAssertTrue(
      app.webViews.staticTexts.firstMatch.waitForExistence(timeout: 15), "The file's diff rendered no content")
    XCTAssertFalse(app.webViews.radioGroups["Side"].exists, "The page still shows its own side switch")
    XCTAssertFalse(app.webViews.buttons["Stage file"].exists, "The page still shows its own Stage file")
    shot("git-ios-file")

    app.segmentedControls.buttons["Unstaged"].firstMatch.tap()
    app.buttons["git-discard-file"].tap()
    XCTAssertTrue(app.navigationBars["Discard changes"].waitForExistence(timeout: 10), "Discard didn't preview")
    app.buttons["Cancel"].firstMatch.tap()
  }

  func testHistory() {
    openDirectory()
    show("History")

    let commits = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'"))

    XCTAssertTrue(commits.firstMatch.waitForExistence(timeout: 15), "History lists no commits")
    shot("git-ios-history")

    let first = commits.firstMatch
    let short = String(first.identifier.dropFirst("commit:".count))

    first.tap()
    XCTAssertTrue(app.navigationBars[short].waitForExistence(timeout: 10))
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The commit never said it's hosted")
    XCTAssertFalse(app.webViews.buttons["Show file tree"].exists, "The page still shows its own file tree toggle")
    shot("git-ios-commit-open")

    app.buttons["Files"].firstMatch.tap()
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'file:'")).firstMatch.waitForExistence(
        timeout: 5),
      "The commit's Files sheet lists nothing")
    shot("git-ios-commit-files")
  }

  func testHistorySearchAuthorsAndFocus() {
    openDirectory()
    show("History")

    let commits = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'"))

    XCTAssertTrue(commits.firstMatch.waitForExistence(timeout: 15), "History lists no commits")

    let search = app.searchFields["git-history-search"]

    app.buttons["search-open"].firstMatch.tap()
    XCTAssertTrue(search.waitForExistence(timeout: 5))
    search.tap()
    search.typeText("Doug\n")
    XCTAssertTrue(
      app.staticTexts.matching(NSPredicate(format: "label MATCHES '1 of [0-9]+'")).firstMatch.waitForExistence(
        timeout: 10), "The search counted nothing")
    app.buttons["Next match"].tap()
    XCTAssertTrue(
      app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH '2 of'")).firstMatch.waitForExistence(
        timeout: 5), "Next didn't step")
    shot("git-ios-history-search")

    app.buttons["git-authors"].tap()

    let doug = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Doug Rattmann'")).firstMatch

    XCTAssertTrue(doug.waitForExistence(timeout: 10), "The authors sheet lists nobody")
    doug.tap()
    app.buttons["Done"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Remove author Doug Rattmann"].waitForExistence(timeout: 10), "No author chip")
    shot("git-ios-history-author")
    app.buttons["Remove author Doug Rattmann"].tap()
    XCTAssertTrue(
      app.buttons["Remove author Doug Rattmann"].waitForNonExistence(timeout: 10), "The author chip stayed")

    app.collectionViews.firstMatch.swipeDown()
    app.buttons["git-branch"].tap()

    let focus = app.buttons["Focus"].firstMatch

    XCTAssertTrue(focus.waitForExistence(timeout: 5), "The branch menu has no Focus")
    focus.tap()

    let chip = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Remove focus'")).firstMatch

    XCTAssertTrue(chip.waitForExistence(timeout: 10), "Focusing showed no chip")
    shot("git-ios-history-focus")
    chip.tap()
    XCTAssertTrue(chip.waitForNonExistence(timeout: 10), "The focus chip stayed")
  }

  // oxlint-disable-next-line visor/comments
  // XCTest runs tests by name, so this sorts after the ones reading the worktree's changes, which the chat may commit.
  func testVisorAskedFromADirectoryOpensItsChat() throws {
    openDirectory()
    show("Changes")

    let ask = app.buttons["Ask Visor to commit"].firstMatch

    XCTAssertTrue(ask.waitForExistence(timeout: 15))
    ask.tap()
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 20), "The chat Visor started didn't open")
    shot("git-ios-folder-asked")
  }

  func testVisorAskedAboutACommitOpensItsChat() throws {
    openDirectory()
    show("History")

    let commit = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'")).firstMatch

    XCTAssertTrue(commit.waitForExistence(timeout: 15), "History lists no commits")
    commit.tap()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The commit never said it's hosted")
    app.buttons["Commit options"].firstMatch.tap()

    let ask = app.buttons["Ask Visor about this commit"].firstMatch

    XCTAssertTrue(ask.waitForExistence(timeout: 5), "The commit's menu has no Ask Visor")
    shot("git-ios-commit-ask")
    ask.tap()
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 20), "The chat Visor started didn't open")
  }

  func testChatGit() throws {
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-431"]
    app.launch()

    let git = app.buttons["Git"].firstMatch

    XCTAssertTrue(git.waitForExistence(timeout: 15))
    git.tap()
    show("Changes", in: "conversation-panel-tab")
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60))
    XCTAssertTrue(app.buttons["Send review to Visor"].waitForExistence(timeout: 5))
    shot("git-ios-chat-changes")

    show("History", in: "conversation-panel-tab")
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'")).firstMatch.waitForExistence(
        timeout: 15))
    shot("git-ios-chat-history")

    show("Changes", in: "conversation-panel-tab")
    app.buttons["Ask Visor to commit"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Git"].waitForExistence(timeout: 15), "Asking Visor didn't go back to the chat")
    shot("git-ios-chat-asked")
  }

  private func openCompare(showing label: String) -> Bool {
    let item = app.buttons[label]

    for _ in 0..<10 {
      app.buttons["More"].firstMatch.tap()

      if item.waitForExistence(timeout: 3) { return true }

      app.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.5)).tap()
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
    shot("git-ios-compare-sheet")

    let picked = commits.element(boundBy: 1)
    let short = String(picked.identifier.dropFirst("compare-commit:".count))

    picked.tap()
    XCTAssertTrue(openCompare(showing: "Against \(short)"), "The compare menu never named Against \(short)")
    app.buttons["Against \(short)"].tap()
    app.buttons["Files"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Files"].waitForExistence(timeout: 10), "No tree of the changed files")
    shot("git-ios-compare-files")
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
    shot("git-ios-compare-history")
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
    shot("conversation-panel-details")

    app.navigationBars.buttons.firstMatch.tap()
    app.buttons["Git"].firstMatch.tap()
    XCTAssertTrue(
      waitUntil(
        tabs.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Changes'")).firstMatch, "isSelected == true"))
    show("Details", in: "conversation-panel-tab")
    XCTAssertTrue(waitUntil(tabs.buttons["Details"], "isSelected == true"))
  }
}
