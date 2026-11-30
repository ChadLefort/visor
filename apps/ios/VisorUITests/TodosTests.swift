import XCTest

final class TodosTests: DemoTestCase {
  func testTodos() throws {
    visit("visor://todos")

    let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Review the release notes'")).firstMatch

    XCTAssertTrue(row.waitForExistence(timeout: 15))
    shot("todos-list")
    row.tap()
    XCTAssertTrue(app.navigationBars["Todo"].waitForExistence(timeout: 5))
    shot("todos-editor")
    app.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Todo"].waitForNonExistence(timeout: 5))
    try requireWritableDemo()

    app.buttons["Add a todo"].firstMatch.tap()

    let field = app.textFields["Add a todo"].firstMatch

    XCTAssertTrue(field.waitForExistence(timeout: 5))
    app.typeText("Water the turret plants")
    app.buttons["Send"].firstMatch.tap()
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Water the turret plants'")).firstMatch
        .waitForExistence(timeout: 10), "The new todo isn't in the list")
    shot("todos-added")

    let done = app.buttons["Done"].firstMatch

    XCTAssertTrue(done.waitForExistence(timeout: 3))
    done.tap()
    XCTAssertTrue(app.buttons["Reopen"].firstMatch.waitForExistence(timeout: 5))
    shot("todos-completed")
  }
}
