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

  private func show(_ segment: String) {
    let button = app.segmentedControls["git-mode"].buttons.matching(
      NSPredicate(format: "label BEGINSWITH %@", segment)
    ).firstMatch

    XCTAssertTrue(button.waitForExistence(timeout: 10))
    button.tap()
  }

  func testChanges() throws {
    openFolder()
    show("Changes")

    let branch = app.buttons["git-branch"]
    let unstaged = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'unstaged:'")).firstMatch

    XCTAssertTrue(branch.waitForExistence(timeout: 15), "No branch row")
    XCTAssertTrue(unstaged.waitForExistence(timeout: 10), "The demo's worktree lists no unstaged files")
    shot("git-ios-changes")

    branch.tap()
    let rebase = app.buttons["Rebase onto main"]

    XCTAssertTrue(rebase.waitForExistence(timeout: 5), "The branch menu has no Rebase onto main")
    shot("git-ios-branch-menu")
    rebase.tap()
    XCTAssertTrue(app.navigationBars["Rebase onto main"].waitForExistence(timeout: 10), "Rebase didn't preview")
    shot("git-ios-preview")
    app.buttons["Cancel"].firstMatch.tap()

    let path = String(unstaged.identifier.dropFirst("unstaged:".count))

    try requireWritableDemo()

    unstaged.swipeRight()
    if app.buttons["Stage"].waitForExistence(timeout: 2) { app.buttons["Stage"].tap() }
    XCTAssertTrue(app.buttons["staged:\(path)"].waitForExistence(timeout: 10), "Swiping didn't stage the file")
    shot("git-ios-staged")

    app.buttons["Git options"].firstMatch.tap()
    app.buttons["Commit…"].firstMatch.tap()
    app.typeText("TEST-431: Stage from the phone")
    shot("git-ios-commit")
    app.buttons["Commit"].firstMatch.tap()
    XCTAssertTrue(
      app.descendants(matching: .any)["git-undo"].buttons["Undo"].waitForExistence(timeout: 15),
      "Committing showed no undo")
    shot("git-ios-undo")
  }

  func testFileDiff() {
    openFolder()
    show("Changes")

    let unstaged = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'unstaged:'")).firstMatch

    XCTAssertTrue(unstaged.waitForExistence(timeout: 15))
    unstaged.tap()
    XCTAssertTrue(
      app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The file's diff never said it's hosted")
    XCTAssertTrue(app.buttons["Stage file"].exists)
    shot("git-ios-file")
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
    shot("git-ios-commit-open")

    app.buttons["Files"].firstMatch.tap()
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'file:'")).firstMatch.waitForExistence(
        timeout: 5),
      "The commit's Files sheet lists nothing")
    shot("git-ios-commit-files")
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

    show("History")
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'")).firstMatch.waitForExistence(
        timeout: 15))
    shot("git-ios-chat-history")
  }
}
