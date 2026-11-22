import XCTest

final class LinkPickerTests: DemoTestCase {
  func testLinkPicker() {
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-428"]
    app.launch()

    let compose = app.buttons["composer-field"]

    XCTAssertTrue(compose.waitForExistence(timeout: 15))
    compose.tap()

    let add = app.buttons["Add attachment"].firstMatch

    XCTAssertTrue(add.waitForExistence(timeout: 5))
    add.tap()

    let link = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Link'")).firstMatch

    XCTAssertTrue(link.waitForExistence(timeout: 5))
    link.tap()

    let search = app.searchFields.firstMatch

    XCTAssertTrue(search.waitForExistence(timeout: 5))
    XCTAssertTrue(app.staticTexts["Todos"].waitForExistence(timeout: 10))
    shot("link-picker-suggestions")

    search.tap()
    search.typeText("TEST-415")

    let ticket = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'TEST-415'")).firstMatch

    XCTAssertTrue(ticket.waitForExistence(timeout: 10))
    XCTAssertTrue(app.staticTexts["Pull requests"].waitForExistence(timeout: 10))
    shot("link-picker-search")

    ticket.tap()
    XCTAssertTrue(waitUntil(ticket, "isSelected == true", timeout: 10))
    shot("link-picker-linked")

    ticket.tap()
    XCTAssertTrue(waitUntil(ticket, "isSelected == false", timeout: 10))
  }
}
