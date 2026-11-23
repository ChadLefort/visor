import XCTest

final class GitHubTests: DemoTestCase {
  func testGithub() {
    visit("visor://github")
    XCTAssertTrue(app.navigationBars["GitHub"].waitForExistence(timeout: 15))
    XCTAssertTrue(labelled("Loading pull requests").waitForNonExistence(timeout: 15))

    // The demo's three web pull requests stack, gathered under their stack's heading.
    XCTAssertTrue(labelled("Stack #7").exists, "The stack wasn't gathered")
    XCTAssertTrue(labelled("2 of 3 in stack #7").exists, "A part doesn't say its place in the stack")
    // The title settles after the list lands, drawing the filter's field empty while it moves.
    XCTAssertTrue(
      waitUntil(app.searchFields.firstMatch, "placeholderValue == 'Filter pull requests' AND isHittable == true"),
      "The filter never settled")
    shot("github-pulls")

    let reviews = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Reviews'")).firstMatch

    reviews.tap()
    XCTAssertTrue(waitUntil(reviews, "isSelected == true"))
    shot("github-reviews")

    let actions = app.buttons["Actions"].firstMatch

    actions.tap()
    XCTAssertTrue(waitUntil(actions, "isSelected == true"))
    XCTAssertTrue(labelled("Loading runs").waitForNonExistence(timeout: 15))
    shot("github-actions")

    visit("visor://github/aperture/test-chambers/pull/121")

    // The title gains the pull request's own once it has loaded.
    let pull = app.navigationBars.matching(NSPredicate(format: "identifier BEGINSWITH '#121 '")).firstMatch
    let files = app.buttons["pull-files"].firstMatch

    XCTAssertTrue(pull.waitForExistence(timeout: 15), "The pull request never loaded")
    shot("github-pull")
    XCTAssertTrue(reveal(files, swipes: 8), "The pull request has no Files changed")
    shot("github-pull-checks")
    files.tap()
    XCTAssertTrue(app.navigationBars["Files"].waitForExistence(timeout: 10))
    shot("github-files")

    let account = app.buttons["file:src/account/AccountPage.tsx"]

    app.buttons["Files"].firstMatch.tap()
    XCTAssertTrue(account.waitForExistence(timeout: 5))
    account.tap()
    XCTAssertTrue(
      app.staticTexts["src/account/AccountPage.tsx"].waitForExistence(timeout: 5), "The picked file isn't showing")
    app.buttons["Files"].firstMatch.tap()
    XCTAssertTrue(waitUntil(account, "isSelected == true"))
    shot("github-files-tree")
    app.buttons["Close"].firstMatch.tap()

    // Each of the stack's parts opens its own page.
    visit("visor://github/aperture/test-chambers/pull/121")

    let top = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "Show saved carts")).firstMatch

    XCTAssertTrue(reveal(top), "The pull request's stack is missing")
    shot("github-pull-stack")
    top.tap()
    XCTAssertTrue(
      app.navigationBars.matching(NSPredicate(format: "identifier BEGINSWITH '#124 '")).firstMatch
        .waitForExistence(timeout: 15), "The stack's top part never opened")

    visit("visor://github/aperture/test-chambers/runs/9001")

    let log = app.buttons["Show the log"].firstMatch

    XCTAssertTrue(log.waitForExistence(timeout: 15))
    shot("github-run")
    log.tap()
    XCTAssertTrue(app.buttons["Close"].firstMatch.waitForExistence(timeout: 5))
    XCTAssertTrue(labelled("Loading the log").waitForNonExistence(timeout: 15))
    shot("github-log")
    app.buttons["Close"].firstMatch.tap()

    let rerun = app.buttons["rerun"].firstMatch
    let failed = app.buttons["Re-run failed jobs"].firstMatch

    XCTAssertTrue(hittable(rerun))
    rerun.tap()
    XCTAssertTrue(failed.waitForExistence(timeout: 5))
    shot("github-rerun-menu")
    failed.tap()
    XCTAssertTrue(app.staticTexts["Re-run failed jobs?"].waitForExistence(timeout: 5))
    shot("github-rerun-confirm")

    // The question shows as a popover without Cancel on a phone; a tap beside it puts it away.
    if app.buttons["Cancel"].exists {
      app.buttons["Cancel"].tap()
    } else {
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.97)).tap()
    }

    XCTAssertTrue(app.buttons["rerun"].waitForExistence(timeout: 5))
  }
}
