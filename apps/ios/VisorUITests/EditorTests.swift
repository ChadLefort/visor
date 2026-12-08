import VisorKit
import XCTest

final class EditorTests: DemoTestCase {
  // oxlint-disable-next-line visor/comments -- ios:ui starts tests once the demo is idle
  /// `bun run ios:ui` starts the tests once the demo is idle, after TEST-431 has made its worktree with src/banner.ts.
  private let folder = "TEST-431-add-greeting-banner"

  @MainActor
  private func open(_ file: String) async throws {
    let directory = try await worktree(folder)
    var link = try XCTUnwrap(URLComponents(string: "visor://editor"))

    link.queryItems = [.init(name: "folder", value: directory), .init(name: "file", value: file)]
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
  func testEditorTabs() async throws {
    try await open("src/banner.ts")
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The page never said it's hosted")

    let title = app.navigationBars.firstMatch.buttons.matching(NSPredicate(format: "label ENDSWITH '.ts'")).firstMatch
    let showing = { (name: String) -> Bool in
      let found = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label ENDSWITH %@", name), object: title)

      return XCTWaiter().wait(for: [found], timeout: 15) == .completed
    }

    XCTAssertTrue(title.waitForExistence(timeout: 15), "The title isn't a menu of open files")
    XCTAssertTrue(showing("banner.ts"))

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
    app.buttons["banner.ts"].firstMatch.tap()
    XCTAssertTrue(showing("banner.ts"), "The menu didn't switch files: \(title.label)")

    title.tap()
    app.buttons["Close others"].firstMatch.tap()
    title.tap()
    XCTAssertTrue(app.buttons["banner.ts"].firstMatch.waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["greeting.ts"].waitForNonExistence(timeout: 5), "Close others left greeting.ts open")
    XCTAssertTrue(app.buttons["Close others"].waitForNonExistence(timeout: 5))
  }

  @MainActor
  func testEditorComments() async throws {
    try await open("src/banner.ts")
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The page never said it's hosted")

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
    app.buttons["Cancel"].firstMatch.tap()
    XCTAssertTrue(dragged.waitForNonExistence(timeout: 5))

    selectBanner()
    app.buttons["More"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Explain"].firstMatch.waitForExistence(timeout: 5), "The selection offers no Explain")
    app.buttons["Comment"].firstMatch.tap()

    let note = app.textViews["comment-note"].exists ? app.textViews["comment-note"] : app.textFields["comment-note"]

    XCTAssertTrue(note.waitForExistence(timeout: 10), "The composer didn't open")

    XCTAssertTrue(app.staticTexts["src/banner.ts:3"].exists, "The comment isn't on the selected line")
    note.typeText("Why is the banner here?")

    // The keyboard's first-run tip covers the sheet.
    if app.buttons["Continue"].waitForExistence(timeout: 1) { app.buttons["Continue"].tap() }

    app.buttons["Send"].firstMatch.tap()

    XCTAssertTrue(waitFor("2-open", 60), "No marker or answer: \(threads.label)")

    gutter(bannerLine, dx: 40).tap()
    XCTAssertTrue(app.buttons["Done"].firstMatch.waitForExistence(timeout: 5), "The marker opened no thread")
    app.buttons["Done"].firstMatch.tap()

    app.buttons["Comments"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Comments"].waitForExistence(timeout: 5))
    app.buttons["Open"].firstMatch.tap()

    let reply = app.textViews["comment-reply"].exists ? app.textViews["comment-reply"] : app.textFields["comment-reply"]

    XCTAssertTrue(reply.waitForExistence(timeout: 5), "The thread takes no reply")
    reply.tap()
    reply.typeText("Thanks. Leave a comment on src/banner.ts:3 as well")
    app.buttons["Send reply"].firstMatch.tap()
    XCTAssertTrue(waitFor("1-open", 60), "The agent left no comment: \(threads.label)")

    app.navigationBars.matching(NSPredicate(format: "identifier BEGINSWITH 'src/banner.ts'")).buttons.firstMatch.tap()

    let agents = app.buttons.matching(NSPredicate(format: "label == 'Open'")).element(boundBy: 1)

    XCTAssertTrue(agents.waitForExistence(timeout: 5), "The list doesn't have the agent's comment")
    agents.tap()
    XCTAssertTrue(reply.waitForExistence(timeout: 5))
    app.buttons["More"].firstMatch.tap()
    app.buttons["Resolve"].firstMatch.tap()
    XCTAssertTrue(waitFor("-resolved", 30), "Not resolved: \(threads.label)")

    app.terminate()
    app.launch()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 30))
    XCTAssertTrue(waitFor("3-open", 30), "The owner's comment didn't come back: \(threads.label)")
  }

  @MainActor
  func testEditsAndSavesAFile() async throws {
    let marker = String(Int.random(in: 100_000_000...999_999_999))

    try await open("index.html")
    app.buttons["More"].firstMatch.tap()
    app.buttons["Plain view"].firstMatch.tap()

    let edit = app.buttons["Edit"].firstMatch

    XCTAssertTrue(app.navigationBars["index.html"].waitForExistence(timeout: 10))
    XCTAssertTrue(edit.waitForExistence(timeout: 10))
    edit.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    app.typeText(marker + "\n")
    app.buttons["Save"].firstMatch.tap()
    XCTAssertTrue(edit.waitForExistence(timeout: 10), "Saving didn't finish the edit")

    let saved: CodeFile = try await DemoAPI.get(try codeFilePath("index.html", in: try await worktree(folder)))

    XCTAssertTrue(saved.text?.contains(marker) == true, "index.html on the Mac doesn't have the saved line")
  }
}
