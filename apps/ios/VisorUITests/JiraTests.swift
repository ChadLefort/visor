import XCTest

final class JiraTests: DemoTestCase {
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
