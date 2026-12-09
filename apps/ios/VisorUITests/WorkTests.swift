import XCTest

// oxlint-disable-next-line visor/comments -- the demo's shared tickets
/// Stops short of Start: starting TEST-415 would empty Assigned and add rows to Needs you for every class after this
/// one on the shard's demo. RouterTests covers what Start posts and opens.
final class WorkTests: DemoTestCase {
  func testAssignedTickets() {
    visit("visor://work")

    let start = app.buttons["assigned-start-TEST-415"]

    XCTAssertTrue(reveal(start, swipes: 8), "Work lists no TEST-415 to start")
    XCTAssertTrue(app.staticTexts["Assigned"].exists, "Work shows no Assigned section")
    shot("work-assigned")

    app.buttons["assigned-TEST-415"].tap()
    XCTAssertTrue(app.buttons["jira-start"].waitForExistence(timeout: 15), "TEST-415's Jira page didn't open")
  }
}
