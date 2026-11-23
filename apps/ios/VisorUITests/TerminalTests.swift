import XCTest

final class TerminalTests: DemoTestCase {
  func testTerminalComposer() {
    app.launchArguments += ["-VisorOpen", "visor://terminal/sample"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Sample"].waitForExistence(timeout: 10))
    shot("terminal-bar")

    app.buttons["Write a message"].firstMatch.tap()

    let field = app.textFields["Write to the terminal"].firstMatch

    XCTAssertTrue(field.waitForExistence(timeout: 5))
    field.typeText("look at this")
    shot("terminal-composer")

    let send = app.buttons["Send"].firstMatch

    send.tap()
    // Send pastes the text into the terminal and empties the composer, which has nothing more to send.
    XCTAssertTrue(waitUntil(send, "isEnabled == false"), "The composer kept its text")
    shot("terminal-composer-sent")

    app.buttons["Back to the terminal"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Snippets"].firstMatch.waitForExistence(timeout: 5))
  }

  func testTerminalGlyphs() {
    app.launchArguments += ["-VisorOpen", "visor://terminal/sample"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Sample"].waitForExistence(timeout: 10))
    shot("terminal-sample")

    let snippets = app.buttons["Snippets"].firstMatch

    XCTAssertTrue(snippets.waitForExistence(timeout: 5))
    snippets.tap()
    XCTAssertTrue(app.buttons["Shell"].waitForExistence(timeout: 5))
    // The group shown last is kept, so another test may have left Agents or Rex.
    app.buttons["Shell"].tap()
    XCTAssertTrue(app.buttons["status"].waitForExistence(timeout: 5))
    shot("terminal-snippets")
    snippets.tap()

    let pad = app.buttons["Arrow pad"].firstMatch

    XCTAssertTrue(pad.waitForExistence(timeout: 5))
    pad.tap()
    XCTAssertTrue(app.buttons["Close the pad"].waitForExistence(timeout: 5))
    shot("terminal-pad")
    app.buttons["Close the pad"].firstMatch.tap()
  }

  /// A Rex terminal's panes, tabs and sessions, against a Visor whose Rex holds a session to try
  /// things on: `VISOR_REX` is a `visor://rex/<session>/<block>` link in it and `VISOR_SERVER` that
  /// Visor, for a demo started with `REX_SERVER`. It splits a pane and closes it again.
  func testRex() throws {
    guard let link = ProcessInfo.processInfo.environment["VISOR_REX"] else {
      throw XCTSkip("VISOR_REX names no Rex terminal to open.")
    }

    app.launchArguments += ["-VisorOpen", link]
    app.launch()

    let title = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Rex:'")).firstMatch

    XCTAssertTrue(title.waitForExistence(timeout: 15))
    shot("rex-terminal")
    title.tap()
    XCTAssertTrue(app.buttons["All sessions"].waitForExistence(timeout: 5))
    shot("rex-menu")
    app.buttons["All sessions"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Done"].waitForExistence(timeout: 5))
    shot("rex-switcher")
    app.buttons["Done"].firstMatch.tap()

    // The session to try things on has two panes, so the floating switcher moves between them. The
    // bar's Panes key brings it out if an earlier run closed it.
    let next = app.buttons["Next pane"].firstMatch

    if !next.waitForExistence(timeout: 5) { app.buttons["Panes"].firstMatch.tap() }

    XCTAssertTrue(next.waitForExistence(timeout: 5))
    let panes = { (count: Int) in
      self.app.descendants(matching: .any).matching(NSPredicate(format: "label ENDSWITH %@", "of \(count)")).firstMatch
    }

    next.tap()
    XCTAssertTrue(panes(2).waitForExistence(timeout: 5))
    shot("rex-next-pane")

    app.buttons["Snippets"].firstMatch.tap()
    app.buttons["Rex"].firstMatch.tap()
    XCTAssertTrue(app.buttons["split down"].waitForExistence(timeout: 5))
    shot("rex-actions")
    app.buttons["split down"].firstMatch.tap()
    shot("rex-split")
    app.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(panes(3).waitForExistence(timeout: 10))
    app.buttons["Snippets"].firstMatch.tap()
    app.buttons["close pane"].firstMatch.tap()
    shot("rex-closed")
    app.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(panes(2).waitForExistence(timeout: 10))
  }

  /// The +, against a Visor whose Rex server starts with no sessions: `VISOR_REX_EMPTY=1` says the
  /// demo was started with `REX_SERVER` naming a throwaway one. From the list it starts a session,
  /// then in that session's terminal opens a window, and from the list again another.
  func testNewRexTerminals() throws {
    guard ProcessInfo.processInfo.environment["VISOR_REX_EMPTY"] == "1" else {
      throw XCTSkip("VISOR_REX_EMPTY says no Rex server of the test's own.")
    }

    visit("visor://terminals")
    XCTAssertTrue(app.staticTexts["No Rex sessions yet. New starts one."].waitForExistence(timeout: 10))

    let newWindow = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'New window in'")).firstMatch

    app.buttons["New"].firstMatch.tap()
    XCTAssertTrue(app.buttons["New Rex session"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["New Visor shell"].exists)
    XCTAssertFalse(newWindow.exists)
    shot("rex-new-empty")
    app.buttons["New Rex session"].firstMatch.tap()

    let title = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Rex:'")).firstMatch

    XCTAssertTrue(waitUntil(title, "label CONTAINS 'tab 1'", timeout: 15))
    shot("rex-new-session")

    app.buttons["New"].firstMatch.tap()
    XCTAssertTrue(newWindow.waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["Split right"].exists)
    XCTAssertTrue(app.buttons["Split down"].exists)
    shot("rex-new-in-terminal")
    newWindow.tap()
    XCTAssertTrue(waitUntil(title, "label CONTAINS 'tab 2'", timeout: 10))

    visit("visor://terminals")
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label CONTAINS 'Tab 2'")).firstMatch.waitForExistence(timeout: 10))
    app.buttons["New"].firstMatch.tap()
    XCTAssertTrue(newWindow.waitForExistence(timeout: 5))
    shot("rex-new-with-session")
    newWindow.tap()
    XCTAssertTrue(waitUntil(title, "label CONTAINS 'tab 3'", timeout: 15))
  }

  /// An agent from the terminal list's + runs where it's asked to: a new window in a Rex session, on a
  /// demo whose `REX_SERVER` is a throwaway Rex (`VISOR_REX_EMPTY=1`). It starts a session first when
  /// there's none, and doesn't type to the agent.
  func testAgentInRexWindow() throws {
    guard ProcessInfo.processInfo.environment["VISOR_REX_EMPTY"] == "1" else {
      throw XCTSkip("VISOR_REX_EMPTY says no Rex server of the test's own.")
    }

    visit("visor://terminals")

    let new = app.buttons["New"].firstMatch
    let title = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Rex:'")).firstMatch

    XCTAssertTrue(new.waitForExistence(timeout: 10))

    if app.staticTexts["No Rex sessions yet. New starts one."].waitForExistence(timeout: 5) {
      new.tap()
      app.buttons["New Rex session"].firstMatch.tap()
      XCTAssertTrue(waitUntil(title, "label CONTAINS 'tab 1'", timeout: 15))
      visit("visor://terminals")
    }

    let agent = app.buttons.matching(
      NSPredicate(
        format:
          "label BEGINSWITH 'New ' AND NOT label BEGINSWITH 'New window' AND NOT label BEGINSWITH 'New Rex' AND NOT label BEGINSWITH 'New Visor'"
      )
    ).firstMatch

    new.tap()
    guard agent.waitForExistence(timeout: 5) else { throw XCTSkip("The Visor has no agent CLIs to start.") }

    agent.tap()
    app.buttons["Home"].firstMatch.tap()

    let window = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'New window in'")).firstMatch

    XCTAssertTrue(window.waitForExistence(timeout: 10))
    XCTAssertTrue(app.buttons["Visor shell"].exists)
    XCTAssertTrue(app.buttons["New Rex session"].exists)
    shot("agent-where")
    window.tap()
    XCTAssertTrue(waitUntil(title, "NOT label CONTAINS 'tab 1'", timeout: 15))
    shot("agent-in-rex-window")
  }

  /// New agent terminals: the Agents group's tiles and the terminal list's +. It starts the first agent
  /// at home, without typing to it, and ends that shell after its screenshot.
  func testAgents() throws {
    visit("visor://terminals")

    let new = app.buttons["New"].firstMatch

    guard new.waitForExistence(timeout: 10) else { throw XCTSkip("The Visor has no agent CLIs to start.") }

    new.tap()
    XCTAssertTrue(app.buttons["New Visor shell"].waitForExistence(timeout: 5))
    shot("agents-new-menu")

    visit("visor://terminal/home")

    let snippets = app.buttons["Snippets"].firstMatch

    XCTAssertTrue(snippets.waitForExistence(timeout: 10))
    snippets.tap()
    app.buttons["Agents"].firstMatch.tap()

    let first = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'New '")).firstMatch

    XCTAssertTrue(first.waitForExistence(timeout: 5))
    shot("agents-tiles")
    first.tap()
    XCTAssertTrue(app.buttons["Home"].waitForExistence(timeout: 5))
    shot("agents-place")
    app.buttons["Home"].firstMatch.tap()

    let terminal = app.buttons["Terminal"].firstMatch

    XCTAssertTrue(terminal.waitForExistence(timeout: 15))
    shot("agents-started")
    terminal.tap()
    app.buttons["End shell"].firstMatch.tap()
    XCTAssertTrue(app.staticTexts["The shell ended"].waitForExistence(timeout: 10))
  }
}
