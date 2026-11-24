import XCTest

/// Git on the phone: a Code folder's Changes and History, a file's diff, a commit full screen, and a
/// chat's Git screen. Staging and committing write, so they run only against a demo of their own.
final class GitTests: DemoTestCase {
  private func openFolder() {
    visit("visor://code")

    let folder = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-431'")).firstMatch

    XCTAssertTrue(folder.waitForExistence(timeout: 15))
    folder.tap()
  }

  private func show(_ segment: String, in picker: String = "git-mode") {
    let button = app.segmentedControls[picker].buttons.matching(
      NSPredicate(format: "label BEGINSWITH %@", segment)
    ).firstMatch

    XCTAssertTrue(button.waitForExistence(timeout: 10))
    button.tap()
  }

  private func rows(_ side: String) -> XCUIElementQuery {
    app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH %@", "\(side):"))
  }

  func testChanges() throws {
    openFolder()
    show("Changes")

    let branch = app.buttons["git-branch"]
    let unstaged = rows("unstaged").firstMatch

    XCTAssertTrue(branch.waitForExistence(timeout: 15), "No branch row")
    XCTAssertTrue(unstaged.waitForExistence(timeout: 10), "The demo's worktree lists no unstaged files")
    shot("git-ios-changes")

    branch.tap()

    let rebase = app.buttons["Rebase onto main"]

    XCTAssertTrue(rebase.waitForExistence(timeout: 5), "The branch menu has no Rebase onto main")
    // The demo's branch has everything on main, so there's nothing to rebase onto it.
    XCTAssertFalse(rebase.isEnabled, "Rebase onto main is offered with nothing to rebase")
    shot("git-ios-branch-menu")
    app.buttons["Push"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Push to origin"].waitForExistence(timeout: 10), "Push didn't preview")
    shot("git-ios-preview")
    app.buttons["Cancel"].firstMatch.tap()

    try requireWritableDemo()

    // Discarding goes through its preview and the server's confirm token.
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

    // Push previews the commits it sends.
    branch.tap()
    app.buttons["Push"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Push to origin"].waitForExistence(timeout: 10), "Push didn't preview")
    shot("git-ios-push")
    app.buttons["git-confirm"].tap()
    XCTAssertTrue(
      app.descendants(matching: .any)["git-undo"].waitForExistence(timeout: 15), "Pushing said nothing")
  }

  // Needs the demo's worktree stopped mid rebase first, which a test can't reach through the app.
  func testConflict() throws {
    try XCTSkipUnless(
      ProcessInfo.processInfo.environment["VISOR_GIT_CONFLICT"] == "1", "Stop a rebase in the demo first.")
    openFolder()
    show("Changes")

    let banner = app.descendants(matching: .any)["git-operation"]

    XCTAssertTrue(banner.waitForExistence(timeout: 15), "A stopped rebase shows no banner")
    shot("git-ios-conflict")

    // The chat on the same worktree shows it too, and aborts from there.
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
    openFolder()
    show("Changes")

    // Whichever side the earlier tests left it on.
    let changed = app.buttons.matching(
      NSPredicate(format: "identifier BEGINSWITH 'unstaged:' OR identifier BEGINSWITH 'staged:'")
    ).firstMatch

    XCTAssertTrue(changed.waitForExistence(timeout: 15), "The demo's worktree lists no changed files")
    changed.tap()
    XCTAssertTrue(
      app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The file's diff never said it's hosted")
    sleep(2)
    XCTAssertFalse(app.webViews.radioGroups["Side"].exists, "The page still shows its own side switch")
    XCTAssertFalse(app.webViews.buttons["Stage file"].exists, "The page still shows its own Stage file")
    shot("git-ios-file")

    // The bar's Discard previews from the pushed screen, not the folder's under it.
    app.segmentedControls.buttons["Unstaged"].firstMatch.tap()
    app.buttons["git-discard-file"].tap()
    XCTAssertTrue(app.navigationBars["Discard changes"].waitForExistence(timeout: 10), "Discard didn't preview")
    app.buttons["Cancel"].firstMatch.tap()
  }

  func testHistory() {
    openFolder()
    show("History")

    let commits = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'"))

    XCTAssertTrue(commits.firstMatch.waitForExistence(timeout: 15), "History lists no commits")
    shot("git-ios-history")

    let first = commits.firstMatch
    let short = String(first.identifier.dropFirst("commit:".count))

    first.tap()
    XCTAssertTrue(app.navigationBars[short].waitForExistence(timeout: 10))
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The commit never said it's hosted")
    // The app's Files sheet is the only file list.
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
    openFolder()
    show("History")

    let commits = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'"))

    XCTAssertTrue(commits.firstMatch.waitForExistence(timeout: 15), "History lists no commits")

    // The server counts what a search finds and leaves the history as it was.
    let search = app.textFields["git-history-search"]

    search.tap()
    // Return searches and puts the keyboard away.
    search.typeText("Doug\n")
    XCTAssertTrue(
      app.staticTexts.matching(NSPredicate(format: "label MATCHES '1 of [0-9]+'")).firstMatch.waitForExistence(
        timeout: 10), "The search counted nothing")
    app.buttons["Next match"].tap()
    XCTAssertTrue(
      app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH '2 of'")).firstMatch.waitForExistence(
        timeout: 5), "Next didn't step")
    shot("git-ios-history-search")

    // An author picked shows as a chip.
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

    // A branch's menu focuses the history on it, and its chip lets go. Stepping scrolled the list, so
    // it goes back to the top for the branch row.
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

  // Asking Visor from a Code folder starts a chat there, which opens. Its name sorts it after the
  // tests that read the worktree's changes, since the chat may commit them.
  func testVisorAskedFromAFolderOpensItsChat() throws {
    try requireWritableDemo()
    openFolder()
    show("Changes")

    let ask = app.buttons["Ask Visor to commit"].firstMatch

    XCTAssertTrue(ask.waitForExistence(timeout: 15))
    ask.tap()
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 20), "The chat Visor started didn't open")
    shot("git-ios-folder-asked")
  }

  // Asking about a commit from a Code folder's history starts a chat in the folder, which opens.
  func testVisorAskedAboutACommitOpensItsChat() throws {
    try requireWritableDemo()
    openFolder()
    show("History")

    let commit = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'")).firstMatch

    XCTAssertTrue(commit.waitForExistence(timeout: 15), "History lists no commits")
    commit.tap()
    app.buttons["Commit options"].firstMatch.tap()

    let ask = app.buttons["Ask Visor about this commit"].firstMatch

    XCTAssertTrue(ask.waitForExistence(timeout: 5), "The commit's menu has no Ask Visor")
    shot("git-ios-commit-ask")
    ask.tap()
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 20), "The chat Visor started didn't open")
  }

  func testChatGit() {
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-431"]
    app.launch()

    let git = app.buttons["Git"].firstMatch

    XCTAssertTrue(git.waitForExistence(timeout: 15))
    git.tap()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60))
    XCTAssertTrue(app.buttons["Send review to Visor"].waitForExistence(timeout: 5))
    shot("git-ios-chat-changes")

    show("History", in: "conversation-panel-tab")
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'")).firstMatch.waitForExistence(
        timeout: 15))
    shot("git-ios-chat-history")

    // Asking Visor to commit messages this chat, so the chat comes back.
    show("Changes", in: "conversation-panel-tab")
    app.buttons["Ask Visor to commit"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Git"].waitForExistence(timeout: 15), "Asking Visor didn't go back to the chat")
    shot("git-ios-chat-asked")
  }

  /// Opens More until its Compare list has `label`, which it gets once the page says what it shows.
  private func openCompare(showing label: String) -> Bool {
    let item = app.buttons[label]

    for _ in 0..<10 {
      app.buttons["More"].firstMatch.tap()

      if item.waitForExistence(timeout: 3) { return true }

      // Closes the menu to open it again.
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.5)).tap()
    }

    return false
  }

  /// Changes compares against a commit picked from the sheet, or from History's menu, and the menu names it.
  func testCompareAgainstACommit() {
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-431"]
    app.launch()

    app.buttons["Git"].firstMatch.tap()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60))
    app.buttons["More"].firstMatch.tap()

    let against = app.buttons["Against a commit…"]

    XCTAssertTrue(against.waitForExistence(timeout: 5), "The compare menu has no Against a commit")
    against.tap()

    let commits = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'compare-commit:'"))

    XCTAssertTrue(commits.firstMatch.waitForExistence(timeout: 15), "The sheet lists no commits")
    shot("git-ios-compare-sheet")

    // The second row, since the first may be the current commit.
    let picked = commits.element(boundBy: 1)
    let short = String(picked.identifier.dropFirst("compare-commit:".count))

    picked.tap()
    XCTAssertTrue(openCompare(showing: "Against \(short)"), "The compare menu never named Against \(short)")
    app.buttons["Against \(short)"].tap()
    app.buttons["Files"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Files"].waitForExistence(timeout: 10), "No tree of the changed files")
    shot("git-ios-compare-files")
    app.buttons["Close"].firstMatch.tap()

    // History's menu compares the working tree with its commit, and opens Changes on it.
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

  /// The conversation's panel is one screen: Details opens it on its tab, Git on Changes, and its
  /// switch moves between them.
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
