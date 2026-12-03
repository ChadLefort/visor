import XCTest

final class EditorTests: DemoTestCase {
  private struct Directory: Decodable {
    let path: String
  }

  private func bannerWorktree() async throws -> String {
    let url = try XCTUnwrap(URL(string: Demo.server + "/api/code/folders"))
    let deadline = Date.now.addingTimeInterval(90)

    while Date.now < deadline {
      let directories = try JSONDecoder().decode([Directory].self, from: try await URLSession.shared.data(from: url).0)

      if let found = directories.first(where: { $0.path.hasSuffix("/TEST-431-add-greeting-banner") }) {
        return found.path
      }

      try await Task.sleep(for: .seconds(1))
    }

    return try XCTUnwrap(nil as String?, "The demo never listed TEST-431's worktree, which has src/banner.ts.")
  }

  @MainActor
  private func openBanner() async throws {
    let directory = try await bannerWorktree()
    var link = try XCTUnwrap(URLComponents(string: "visor://editor"))

    link.queryItems = [.init(name: "folder", value: directory), .init(name: "file", value: "src/banner.ts")]
    app.launchArguments += ["-VisorOpen", try XCTUnwrap(link.url).absoluteString]
    app.launch()
  }

  private func line(_ text: String) -> XCUIElement { app.webViews.firstMatch.staticTexts[text].firstMatch }

  private var bannerLine: XCUIElement { line("export const banner = (name: string) =>") }

  /// Line 3's "banner", selected by holding it, as text the owner can't edit selects on an iPhone; the
  /// demo's files open read-only.
  private func selectBanner() {
    XCTAssertTrue(bannerLine.waitForExistence(timeout: 30), "The page never showed src/banner.ts")
    bannerLine.coordinate(withNormalizedOffset: CGVector(dx: 0.41, dy: 0.5)).press(forDuration: 1)
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label ENDSWITH 'Fix'")).firstMatch.waitForExistence(timeout: 5),
      "Holding the word selected nothing")
  }

  /// Where the page draws a line's number, or past it, its comment marker. It hides its gutter from
  /// accessibility, so it's found beside the line's text.
  private func gutter(_ line: XCUIElement, dx: CGFloat) -> XCUICoordinate {
    app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: dx, dy: line.frame.midY))
  }

  @MainActor
  func testEditorProbe() async throws {
    try await openBanner()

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

  @MainActor
  func testEditorTabs() async throws {
    try await openBanner()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The page never said it's hosted")

    let title = app.navigationBars.firstMatch.buttons.matching(NSPredicate(format: "label ENDSWITH '.ts'")).firstMatch
    let showing = { (name: String) -> Bool in
      let found = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label ENDSWITH %@", name), object: title)

      return XCTWaiter().wait(for: [found], timeout: 15) == .completed
    }

    XCTAssertTrue(title.waitForExistence(timeout: 15), "The title isn't a menu of open files")
    XCTAssertTrue(showing("banner.ts"))
    shot("editor-tabs")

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

  @MainActor
  func testEditorComments() async throws {
    try requireWritableDemo()
    try await openBanner()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The page never said it's hosted")
    shot("comments-editor")

    let threads = app.staticTexts["editor-threads"]
    let waitFor = { (text: String, timeout: TimeInterval) -> Bool in
      let found = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", text), object: threads)

      return XCTWaiter().wait(for: [found], timeout: timeout) == .completed
    }

    let first = line("import { greeting } from './greeting';")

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

    XCTAssertTrue(waitFor("2-open", 60), "No marker or answer: \(threads.label)")
    shot("comments-markers")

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
    reply.typeText("Thanks. Leave a comment on src/banner.ts:3 as well")
    app.buttons["Send reply"].firstMatch.tap()
    XCTAssertTrue(waitFor("1-open", 60), "The agent left no comment: \(threads.label)")
    shot("comments-replied")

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

    app.terminate()
    app.launch()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 30))
    XCTAssertTrue(waitFor("3-open", 30), "The owner's comment didn't come back: \(threads.label)")
    shot("comments-reopened")
  }
}
