import XCTest

final class PanesTests: DemoTestCase {
  func testHoldingATitleOpensAndMovesPanes() throws {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let picker = app.searchFields["pane-picker-field"]

    drag(from: 0.09, to: 0.5)
    XCTAssertFalse(picker.waitForExistence(timeout: 2), "A pane let go on the cross still opened")

    drag(from: 0.09, to: 0.75)
    XCTAssertTrue(picker.waitForExistence(timeout: 5))
    XCTAssertGreaterThan(picker.frame.minY, app.frame.midY)

    drag(from: 0.09, to: 0.75)
    XCTAssertTrue(waitUntil(picker, "exists == true"))
    XCTAssertLessThan(picker.frame.minY, app.frame.midY)

    drag(from: 0.55, to: 0.6, across: 0.99)
    XCTAssertTrue(
      app.staticTexts["Needs you"].waitForNonExistence(timeout: 5), "A pane let go off the side stayed open")
    XCTAssertTrue(picker.exists)
  }

  func testHoldingATitleThatIsAMenuOpensAPane() throws {
    try launchShowingGLaDOS()

    drag(from: 0.09, to: 0.75)
    XCTAssertTrue(app.searchFields["pane-picker-field"].waitForExistence(timeout: 5))

    app.buttons["Showing GLaDOS"].tap()
    XCTAssertTrue(app.buttons["Back to Visor"].waitForExistence(timeout: 5), "A tap no longer opens the title's menu")
  }

  func testHoldingATitleOnTheLeftSwapsThePanes() throws {
    open(["/todos", "/chat/TEST-428"])

    let titles = app.buttons.matching(identifier: "pane-title")
    let todos = titles.matching(NSPredicate(format: "label BEGINSWITH 'Todos'")).firstMatch

    XCTAssertTrue(todos.waitForExistence(timeout: 15))
    XCTAssertLessThan(todos.frame.minY, app.frame.midY)

    hold(todos, dropAt: CGVector(dx: 0.4, dy: 0.75))
    XCTAssertTrue(waitUntil { todos.exists && todos.frame.minY > self.app.frame.midY }, "Holding Todos didn't carry it")
  }

  func testHoldingTheEditorsTitleMenuCarriesItsPane() async throws {
    let folder = try await worktree("TEST-431-add-greeting-banner")

    open(["/editor?folder=\(folder)&file=index.html", "/chat/TEST-428"])

    let title = app.buttons["index.html"].firstMatch

    XCTAssertTrue(title.waitForExistence(timeout: 20))
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The page never said it's hosted")
    shot("editor-before")
    hold(title, dropAt: CGVector(dx: 0.4, dy: 0.75))
    shot("editor-after")
    XCTAssertTrue(
      waitUntil { title.exists && title.frame.minY > self.app.frame.midY }, "Holding the editor's title didn't carry it"
    )
  }

  func testTheFloatingButtonBringsPanesBackAndClosingOneHidesTheTabBar() throws {
    open(["/chat/TEST-428", "/chat/TEST-431"])

    let divider = app.descendants(matching: .any)["pane-divider"]
    let button = app.buttons["show-all-panes"]

    XCTAssertTrue(divider.waitForExistence(timeout: 15))
    divider.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).press(
      forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.99)))
    XCTAssertTrue(hittable(button), "The top pane didn't fill the screen")

    let start = button.frame

    button.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).press(
      forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6)),
      withVelocity: .slow, thenHoldForDuration: 0.3)
    XCTAssertTrue(waitUntil { button.exists && abs(button.frame.midX - self.app.frame.midX) < 40 })
    XCTAssertNotEqual(button.frame, start)

    button.tap()
    XCTAssertTrue(divider.waitForExistence(timeout: 5), "Tapping the button didn't bring the panes back")

    drag(from: 0.09, to: 0.12, across: 0.99)
    XCTAssertTrue(divider.waitForNonExistence(timeout: 5), "A pane let go off the side stayed open")
    XCTAssertFalse(app.tabBars.firstMatch.waitForExistence(timeout: 2), "The tab bar came up over the chat")
  }

  func testClosingAPaneBesideADiffKeepsTheTabBarAway() async throws {
    let folder = try await worktree("TEST-431-add-greeting-banner")

    open(["/directory?folder=\(folder)&changes=true", "/chat/TEST-428"])

    let file = app.buttons["unstaged:src/banner.ts"]
    let divider = app.descendants(matching: .any)["pane-divider"]

    XCTAssertTrue(file.waitForExistence(timeout: 15))
    file.tap()
    XCTAssertTrue(file.waitForNonExistence(timeout: 10))

    drag(from: 0.55, to: 0.6, across: 0.99)
    XCTAssertTrue(divider.waitForNonExistence(timeout: 5))
    XCTAssertFalse(app.tabBars.firstMatch.waitForExistence(timeout: 2), "The tab bar came up over the diff")
  }

  private func open(_ panes: [String]) {
    app.launchArguments += ["-VisorPanes", panes.joined(separator: "|")]
    app.launch()
  }

  private func hold(_ title: XCUIElement, dropAt spot: CGVector) {
    title.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).press(
      forDuration: 0.6, thenDragTo: app.coordinate(withNormalizedOffset: spot), withVelocity: .default,
      thenHoldForDuration: 1)
  }

  private func drag(from start: CGFloat, to end: CGFloat, across: CGFloat = 0.5) {
    let finger = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: start))

    finger.press(
      forDuration: 0.6, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: across, dy: end)),
      withVelocity: .default, thenHoldForDuration: 1)
  }
}
