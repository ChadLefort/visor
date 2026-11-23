import XCTest

/// Switches and bars pinned over a scrolling screen stay put as it scrolls, with what scrolls under
/// them blurred away. One screenshot of each kind, scrolled.
final class PinnedBarsTests: DemoTestCase {
  // The bar still takes a tap where it was drawn, once the list scrolled under it.
  private func scrolledUnder(_ bar: XCUIElement, _ name: String) {
    XCTAssertTrue(bar.waitForExistence(timeout: 20), "\(name) has no bar")
    app.swipeUp(velocity: .slow)
    shot("pinned-\(name)")
    XCTAssertTrue(bar.frame.minY > 0 && bar.frame.maxY < app.frame.maxY, "\(name)'s bar scrolled away")
  }

  func testCodeHistory() {
    visit("visor://code")

    let folder = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-431'")).firstMatch

    XCTAssertTrue(folder.waitForExistence(timeout: 15))
    folder.tap()

    let modes = app.segmentedControls["git-mode"]

    XCTAssertTrue(modes.waitForExistence(timeout: 10))
    modes.buttons.matching(NSPredicate(format: "label BEGINSWITH 'History'")).firstMatch.tap()
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'")).firstMatch.waitForExistence(
        timeout: 15))
    scrolledUnder(modes, "code-history")
  }

  func testChatGit() {
    visit("visor://chat/TEST-431")

    let git = app.buttons["Git"].firstMatch

    XCTAssertTrue(git.waitForExistence(timeout: 15))
    git.tap()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60))
    let tabs = app.segmentedControls["conversation-panel-tab"]

    scrolledUnder(tabs, "chat-git")

    // The history, a long list, scrolled well under the switch.
    tabs.buttons["History"].tap()
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'")).firstMatch.waitForExistence(
        timeout: 15))
    scrolledUnder(tabs, "chat-history")
  }

  func testBrowserBar() {
    visit("visor://browser")

    let site = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Enrichment Center'")).firstMatch

    XCTAssertTrue(site.waitForExistence(timeout: 20))
    site.tap()
    XCTAssertTrue(app.webViews.buttons["Log on"].waitForExistence(timeout: 15))
    scrolledUnder(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Address'")).firstMatch, "browser")
  }

  func testWork() {
    visit("visor://work")
    scrolledUnder(app.segmentedControls.firstMatch, "work")
  }

  func testServers() {
    visit("visor://servers")

    // A server's page, whose switch picks the range its charts cover.
    let server = app.collectionViews.cells.firstMatch

    XCTAssertTrue(server.waitForExistence(timeout: 20))
    server.tap()
    scrolledUnder(app.segmentedControls.firstMatch, "servers")
  }

  func testGitHub() {
    visit("visor://github")
    XCTAssertTrue(app.navigationBars["GitHub"].waitForExistence(timeout: 15))

    let reviews = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Reviews'")).firstMatch

    scrolledUnder(reviews, "github")
    reviews.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    XCTAssertTrue(waitUntil(reviews, "isSelected == true"), "The tabs don't take a tap over the list")
  }
}
