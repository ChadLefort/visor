import XCTest

/// The editor tests open files in `VISOR_PROBE_FOLDER`, one of the demo's folders from
/// `/api/code/folders`, like a ticket's worktree.
final class EditorTests: DemoTestCase {
  private func openBanner() throws {
    guard let folder = ProcessInfo.processInfo.environment["VISOR_PROBE_FOLDER"] else {
      throw XCTSkip("VISOR_PROBE_FOLDER names no demo folder to open files in.")
    }

    var link = try XCTUnwrap(URLComponents(string: "visor://editor"))

    link.queryItems = [.init(name: "folder", value: folder), .init(name: "file", value: "src/banner.ts")]
    app.launchArguments += ["-VisorOpen", try XCTUnwrap(link.url).absoluteString]
    app.launch()
  }

  /// A line of the open file as the page lays it out, which it does a while after it says it's hosted.
  private func line(_ text: String) -> XCUIElement { app.webViews.firstMatch.staticTexts[text].firstMatch }

  private var bannerLine: XCUIElement { line("export const banner = (name: string) =>") }

  /// Line 3's "banner", a double tap on which selects it.
  private func selectBanner() {
    XCTAssertTrue(bannerLine.waitForExistence(timeout: 30), "The page never showed src/banner.ts")
    bannerLine.coordinate(withNormalizedOffset: CGVector(dx: 0.41, dy: 0.5)).doubleTap()
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label ENDSWITH 'Fix'")).firstMatch.waitForExistence(timeout: 5),
      "The double tap selected nothing")
  }

  /// Where the page draws a line's number, or past it, its comment marker. It hides its gutter from
  /// accessibility, so it's found beside the line's text.
  private func gutter(_ line: XCUIElement, dx: CGFloat) -> XCUICoordinate {
    app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: dx, dy: line.frame.midY))
  }

  /// Selecting a word brings up the page's own actions over the code.
  func testEditorProbe() throws {
    try openBanner()

    XCTAssertTrue(
      app.staticTexts["editor-ready"].waitForExistence(timeout: 20),
      "The page never said it's hosted: \(app.staticTexts["editor-log"].firstMatch.label)")
    selectBanner()
    shot("editor-selected")

    app.buttons["More"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Find file"].firstMatch.waitForExistence(timeout: 5))
    shot("editor-actions")

    let explain = app.buttons["Explain"].firstMatch

    XCTAssertTrue(explain.exists)
    explain.tap()
    shot("editor-explain")
  }

  /// The title lists the open files in place of the page's tab row: open a second one, switch back
  /// through the menu, and close the other.
  func testEditorTabs() throws {
    try openBanner()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The page never said it's hosted")

    // The system's title menu, labelled with the open file's name.
    let title = app.navigationBars.firstMatch.buttons.matching(NSPredicate(format: "label ENDSWITH '.ts'")).firstMatch
    let showing = { (name: String) -> Bool in
      let found = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label ENDSWITH %@", name), object: title)

      return XCTWaiter().wait(for: [found], timeout: 15) == .completed
    }

    XCTAssertTrue(title.waitForExistence(timeout: 15), "The title isn't a menu of open files")
    XCTAssertTrue(showing("banner.ts"))
    shot("editor-tabs")

    // A second file, from the page's own Find file.
    app.buttons["More"].firstMatch.tap()
    app.buttons["Find file"].firstMatch.tap()

    let query = app.webViews.firstMatch.textFields.firstMatch

    XCTAssertTrue(query.waitForExistence(timeout: 10), "Find file didn't open")
    query.tap()
    query.typeText("greeting.ts")

    let found = app.webViews.firstMatch.descendants(matching: .any).matching(
      NSPredicate(
        format: "label BEGINSWITH 'greeting.ts' AND elementType != %d", XCUIElement.ElementType.textField.rawValue)
    ).firstMatch

    XCTAssertTrue(found.waitForExistence(timeout: 10), "Find file found no greeting.ts")
    found.tap()
    XCTAssertTrue(showing("greeting.ts"), "The second file didn't open: \(title.label)")

    title.tap()
    XCTAssertTrue(app.buttons["banner.ts"].firstMatch.waitForExistence(timeout: 5))
    shot("editor-tabs-menu")
    app.buttons["banner.ts"].firstMatch.tap()
    XCTAssertTrue(showing("banner.ts"), "The menu didn't switch files: \(title.label)")

    title.tap()
    app.buttons["Close others"].firstMatch.tap()
    title.tap()
    XCTAssertTrue(app.buttons["banner.ts"].firstMatch.waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["greeting.ts"].waitForNonExistence(timeout: 5), "Close others left greeting.ts open")
    XCTAssertTrue(app.buttons["Close others"].waitForNonExistence(timeout: 5))
    shot("editor-tabs-closed")
  }

  /// Comments in the editor are the app's own: select lines, comment, see the marker, open the
  /// thread from the list, answer the agent's reply, and see the agent resolve it.
  func testEditorComments() throws {
    try requireWritableDemo()
    try openBanner()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The page never said it's hosted")
    shot("comments-editor")

    let threads = app.staticTexts["editor-threads"]
    let waitFor = { (text: String, timeout: TimeInterval) -> Bool in
      let found = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", text), object: threads)

      return XCTWaiter().wait(for: [found], timeout: timeout) == .completed
    }

    let first = line("import { greeting } from './greeting';")

    // A finger down the line numbers opens the composer on those lines, as the web's drag opens its box.
    XCTAssertTrue(first.waitForExistence(timeout: 30), "The page never showed src/banner.ts")
    gutter(first, dx: 23).press(
      forDuration: 0.05, thenDragTo: gutter(bannerLine, dx: 23), withVelocity: .slow, thenHoldForDuration: 0.3)

    let dragged = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'src/banner.ts:1-3'")).firstMatch

    XCTAssertTrue(dragged.waitForExistence(timeout: 10), "Dragging the numbers opened no composer")
    shot("comments-gutter-drag")
    app.buttons["Cancel"].firstMatch.tap()
    XCTAssertTrue(dragged.waitForNonExistence(timeout: 5))

    selectBanner()
    app.buttons["More"].firstMatch.tap()
    app.buttons["Comment"].firstMatch.tap()

    let note = app.textViews["comment-note"].exists ? app.textViews["comment-note"] : app.textFields["comment-note"]

    XCTAssertTrue(note.waitForExistence(timeout: 10), "The composer didn't open")

    XCTAssertTrue(app.staticTexts["src/banner.ts:3"].exists, "The comment isn't on the selected line")
    note.typeText("Why is the banner here?")

    // The keyboard's first-run tip covers the sheet.
    if app.buttons["Continue"].waitForExistence(timeout: 1) { app.buttons["Continue"].tap() }

    shot("comments-composer")
    app.buttons["Send"].firstMatch.tap()

    // The demo's agent answers a question in its thread.
    XCTAssertTrue(waitFor("2-open", 60), "No marker or answer: \(threads.label)")
    shot("comments-markers")

    // The marker beside the line, just past its number.
    gutter(bannerLine, dx: 40).tap()
    XCTAssertTrue(app.buttons["Done"].firstMatch.waitForExistence(timeout: 5), "The marker opened no thread")
    shot("comments-thread-marker")
    app.buttons["Done"].firstMatch.tap()

    app.buttons["Comments"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Comments"].waitForExistence(timeout: 5))
    shot("comments-list")
    app.buttons["Open"].firstMatch.tap()

    let reply = app.textViews["comment-reply"].exists ? app.textViews["comment-reply"] : app.textFields["comment-reply"]

    XCTAssertTrue(reply.waitForExistence(timeout: 5), "The thread takes no reply")
    shot("comments-thread")
    reply.tap()
    // The demo's agent leaves a comment of its own when asked to.
    reply.typeText("Thanks. Leave a comment on src/banner.ts:3 as well")
    app.buttons["Send reply"].firstMatch.tap()
    XCTAssertTrue(waitFor("1-open", 60), "The agent left no comment: \(threads.label)")
    shot("comments-replied")

    // Back to the list, to resolve the agent's.
    app.navigationBars.matching(NSPredicate(format: "identifier BEGINSWITH 'src/banner.ts'")).buttons.firstMatch.tap()

    let agents = app.buttons.matching(NSPredicate(format: "label == 'Open'")).element(boundBy: 1)

    XCTAssertTrue(agents.waitForExistence(timeout: 5), "The list doesn't have the agent's comment")
    agents.tap()
    XCTAssertTrue(reply.waitForExistence(timeout: 5))
    shot("comments-agent-thread")
    app.buttons["More"].firstMatch.tap()
    app.buttons["Resolve"].firstMatch.tap()
    XCTAssertTrue(waitFor("-resolved", 30), "Not resolved: \(threads.label)")
    shot("comments-resolved")

    // The page forgets with its screen; the app brings the comment back.
    app.terminate()
    app.launch()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 30))
    XCTAssertTrue(waitFor("3-open", 30), "The owner's comment didn't come back: \(threads.label)")
    shot("comments-reopened")
  }
}
