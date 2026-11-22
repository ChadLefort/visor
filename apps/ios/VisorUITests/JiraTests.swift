import XCTest

final class JiraTests: DemoTestCase {
  // The board, a card's Move to, its filters, an issue and its status and assignee pickers. Dragging
  // cards between columns writes, so only against a demo of this test's own.
  func testJira() {
    visit("visor://home")
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    shot("jira-home")
    app.buttons["Sidebar"].firstMatch.tap()

    let place = app.buttons["place-jira"]

    XCTAssertTrue(hittable(place))
    shot("jira-sidebar")
    place.tap()
    XCTAssertTrue(app.navigationBars["Jira"].waitForExistence(timeout: 10))
    XCTAssertTrue(column("To Do").waitForExistence(timeout: 10))
    XCTAssertTrue(column("Ready to Release").exists)
    shot("jira-board")

    let welcome = card("TEST-421")

    XCTAssertTrue(welcome.waitForExistence(timeout: 5))
    welcome.press(forDuration: 1)

    let moveTo = app.buttons["Move to…"].firstMatch

    XCTAssertTrue(moveTo.waitForExistence(timeout: 5))
    shot("jira-card-menu")
    moveTo.tap()

    let move = app.navigationBars["Move TEST-421"]

    XCTAssertTrue(move.waitForExistence(timeout: 5))
    shot("jira-card-move")
    app.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(move.waitForNonExistence(timeout: 5))

    if Demo.writable { dragBetweenColumns() }

    let mine = app.buttons["Assigned to me"].firstMatch

    app.buttons["jira-filters"].firstMatch.tap()
    XCTAssertTrue(mine.waitForExistence(timeout: 5))
    shot("jira-filters")
    mine.tap()

    let issue = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Companion cube'")).firstMatch

    XCTAssertTrue(issue.waitForExistence(timeout: 5))
    shot("jira-mine")

    // It's in the second column, so the board swipes along to it.
    for _ in 0..<3 where !issue.isHittable { app.scrollViews.firstMatch.swipeLeft() }

    issue.tap()
    XCTAssertTrue(app.buttons["jira-status"].waitForExistence(timeout: 10))
    shot("jira-issue")

    let moving = app.navigationBars.matching(NSPredicate(format: "identifier BEGINSWITH 'Move '")).firstMatch

    app.buttons["jira-status"].tap()
    XCTAssertTrue(moving.waitForExistence(timeout: 5))
    shot("jira-move")
    app.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(moving.waitForNonExistence(timeout: 5))

    let assigning = app.navigationBars.matching(NSPredicate(format: "identifier BEGINSWITH 'Assign '")).firstMatch

    app.buttons["jira-assignee"].firstMatch.tap()
    XCTAssertTrue(assigning.waitForExistence(timeout: 5))
    shot("jira-assignee")
    app.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(assigning.waitForNonExistence(timeout: 5))

    app.swipeUp()
    XCTAssertTrue(app.textFields["Comment, in Markdown"].firstMatch.waitForExistence(timeout: 5))
    shot("jira-comments")
  }

  private func column(_ name: String) -> XCUIElement { app.descendants(matching: .any)["jira-column-\(name)"] }

  private func card(_ key: String) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", key)).firstMatch
  }

  // A card dragged onto the next column, which peeks at the board's edge, moves there. One dragged to
  // a column off screen goes by the strip of columns a lift shows, and QA's two statuses ask which.
  private func dragBetweenColumns() {
    let cake = card("TEST-426")
    let moved = column("In Progress").buttons.matching(NSPredicate(format: "label BEGINSWITH 'TEST-426'")).firstMatch

    XCTAssertTrue(cake.waitForExistence(timeout: 5))
    // Dropped at once: held at the edge, the board scrolls on under the card, by how far depends on
    // how busy the machine is. So the card is looked for in its column, not where the board left it.
    cake.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      .press(
        forDuration: 1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.45)),
        withVelocity: .slow, thenHoldForDuration: 0.1)
    XCTAssertTrue(moved.waitForExistence(timeout: 10), "The card didn't move to the next column")
    shot("jira-dropped")

    // The drop may have settled the board on the next column, past the card dragged below.
    for _ in 0..<2 where !column("To Do").isHittable { app.scrollViews.firstMatch.swipeRight() }

    XCTAssertTrue(hittable(column("To Do")), "The board doesn't go back to To Do")

    // The strip lays its five columns out three to a row just above the tab bar, so QA starts the second
    // and lowest row.
    let foot = app.tabBars.firstMatch.frame.minY
    let cell = (app.frame.width - 32 - 20 - 16) / 3
    let qa = CGVector(dx: (26 + cell / 2) / app.frame.width, dy: (foot - 44) / app.frame.height)

    card("TEST-421").coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      .press(
        forDuration: 1, thenDragTo: app.coordinate(withNormalizedOffset: qa), withVelocity: .slow,
        thenHoldForDuration: 2)

    let passed = app.buttons["QA Passed"].firstMatch

    XCTAssertTrue(passed.waitForExistence(timeout: 5))
    shot("jira-drop-choose")
    passed.tap()
    XCTAssertTrue(waitUntil(column("QA"), "label ENDSWITH '3 issues'", timeout: 10))
    shot("jira-dropped-off-screen")
  }

  func testJiraStart() throws {
    try requireWritableDemo()
    visit("visor://jira/TEST-415")

    let start = app.buttons["jira-start"].firstMatch

    XCTAssertTrue(start.waitForExistence(timeout: 15))
    shot("jira-write-start")
    start.tap()
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 15))
    shot("jira-write-started")
  }

  func testJiraMoveAndComment() throws {
    try requireWritableDemo()
    visit("visor://jira/TEST-417")

    let status = app.buttons["jira-status"]

    XCTAssertTrue(status.waitForExistence(timeout: 15))
    shot("jira-write-issue")
    status.tap()

    let passed = app.buttons.matching(NSPredicate(format: "label CONTAINS 'QA Passed'")).firstMatch

    XCTAssertTrue(passed.waitForExistence(timeout: 5))
    passed.tap()
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label CONTAINS 'Status: QA Passed'")).firstMatch.waitForExistence(
        timeout: 10))
    shot("jira-write-moved")

    app.swipeUp()

    let field = app.textFields["Comment, in Markdown"].firstMatch

    XCTAssertTrue(field.waitForExistence(timeout: 5))
    field.tap()
    app.typeText("Checked on the phone.")
    app.buttons["Send"].firstMatch.tap()
    // The demo takes a comment without keeping it, so a send that worked leaves no error behind.
    XCTAssertFalse(app.alerts["Something went wrong"].waitForExistence(timeout: 4))
    shot("jira-write-commented")
  }
}
