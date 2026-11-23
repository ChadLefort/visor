import XCTest

final class CodeTests: DemoTestCase {
  func testCode() throws {
    visit("visor://code")

    let folder = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-431'")).firstMatch

    XCTAssertTrue(folder.waitForExistence(timeout: 15))
    shot("code-folders")
    folder.tap()

    let changed = app.buttons.matching(NSPredicate(format: "label CONTAINS 'index.html'")).firstMatch

    XCTAssertTrue(changed.waitForExistence(timeout: 5))
    shot("code-files")
    changed.tap()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 20))
    shot("code-editor")

    // The app's own view of the file, its diff and its editing.
    app.buttons["More"].firstMatch.tap()
    app.buttons["Plain view"].firstMatch.tap()

    let edit = app.buttons["Edit"].firstMatch

    XCTAssertTrue(app.navigationBars["index.html"].waitForExistence(timeout: 5))
    XCTAssertTrue(edit.waitForExistence(timeout: 10))
    shot("code-file")
    try requireWritableDemo()

    edit.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    app.typeText("<!-- edited on the phone -->\n")
    shot("code-editing")
    app.buttons["Save"].firstMatch.tap()
    XCTAssertTrue(edit.waitForExistence(timeout: 10), "Saving didn't finish the edit")
    shot("code-saved")
  }

  func testChanges() {
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-431"]
    app.launch()

    let changes = app.buttons["Changes"].firstMatch

    XCTAssertTrue(changes.waitForExistence(timeout: 15))
    changes.tap()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The diff never said it's hosted")
    shot("changes-diff")

    // The changed files' tree: a pick shows that file, which is checked the next time it opens.
    let files = app.buttons["Files"].firstMatch
    let rows = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'file:'"))

    files.tap()
    XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 5), "The tree lists no changed files")

    let picked = rows.element(boundBy: rows.count - 1)
    let path = picked.identifier

    picked.tap()
    XCTAssertTrue(picked.waitForNonExistence(timeout: 5), "Picking a file didn't close the tree")
    files.tap()
    XCTAssertTrue(waitUntil(app.buttons[path], "isSelected == true", timeout: 10), "The picked file isn't checked")
    shot("changes-files")
    app.buttons["Close"].firstMatch.tap()

    let branch = app.buttons["Against main"]

    app.buttons["More"].firstMatch.tap()
    XCTAssertTrue(branch.waitForExistence(timeout: 5))
    branch.tap()
    XCTAssertTrue(branch.waitForNonExistence(timeout: 5))
    shot("changes-branch")

    app.buttons["Comments"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Comments"].waitForExistence(timeout: 5))
    shot("changes-comments")
  }

  // Scrolls the list until the row is on screen, as rows further down aren't drawn until then.
  @discardableResult
  private func reveal(_ row: XCUIElement) -> XCUIElement {
    for _ in 0..<12 where !(row.exists && row.isHittable) { app.swipeUp(velocity: .slow) }

    return row
  }

  // The file tree: a folder opens and closes in place, a file inside it opens in the editor, and a
  // search opens the folders its matches sit in.
  func testFileTree() {
    visit("visor://code")

    let folder = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-431'")).firstMatch

    XCTAssertTrue(folder.waitForExistence(timeout: 15))
    shot("file-tree-folders")
    folder.tap()

    let source = app.buttons["folder:src"]
    let nested = app.buttons["file:src/greeting.ts"]

    XCTAssertTrue(app.staticTexts["Files"].waitForExistence(timeout: 10))
    reveal(source)
    // Closed until the owner opens it, unless an earlier run left it open.
    if source.value as? String == "Expanded" { source.tap() }
    XCTAssertFalse(nested.waitForExistence(timeout: 1))
    shot("file-tree-collapsed")

    source.tap()
    XCTAssertEqual(source.value as? String, "Expanded")
    XCTAssertTrue(nested.waitForExistence(timeout: 2))
    shot("file-tree-expanded")

    source.tap()
    XCTAssertEqual(source.value as? String, "Collapsed")
    XCTAssertFalse(nested.waitForExistence(timeout: 1))

    source.tap()
    nested.tap()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 20))
    shot("file-tree-editor")

    app.navigationBars.buttons.firstMatch.tap()
    XCTAssertTrue(source.waitForExistence(timeout: 5))
    // It stays open on the way back.
    XCTAssertEqual(source.value as? String, "Expanded")
    source.tap()

    let search = app.searchFields.firstMatch

    XCTAssertTrue(search.waitForExistence(timeout: 5))
    search.tap()
    search.typeText("chamb")
    XCTAssertTrue(app.buttons["file:src/chambers.ts"].waitForExistence(timeout: 3))
    XCTAssertFalse(app.buttons["file:src/greeting.ts"].exists)
    shot("file-tree-search")
  }
}
