import XCTest

final class TerminalTests: DemoTestCase {
  func testTerminalComposer() {
    app.launchArguments += ["-VisorOpen", "visor://terminal/sample"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Sample"].waitForExistence(timeout: 10))
    shot("terminal-bar")

    app.buttons["Write a message"].firstMatch.tap()

    let empty = app.textFields["Write to the terminal"].firstMatch

    XCTAssertTrue(empty.waitForExistence(timeout: 5))
    empty.typeText("look at this")
    shot("terminal-composer")

    // The placeholder was its label, so with text in it the field goes by its text.
    let field = app.textFields.element(matching: NSPredicate(format: "value == 'look at this'"))
    let terminal = app.textViews["Terminal"].firstMatch

    XCTAssertLessThanOrEqual(terminal.frame.maxY, field.frame.minY)

    let keyboards = app.keyboards
    let composerTop = field.frame.minY

    terminal.swipeDown()
    XCTAssertTrue(waitUntil { keyboards.count == 0 }, "The swipe left the keyboard up")
    XCTAssertTrue(waitUntil { terminal.frame.maxY > composerTop }, "The terminal didn't take the composer's place")
    shot("terminal-composer-down")

    terminal.tap()
    XCTAssertTrue(waitUntil(field, "hasKeyboardFocus == true"), "The tap didn't bring the composer back")

    let send = app.buttons["Send"].firstMatch

    send.tap()
    // Send pastes the text into the terminal and empties the composer, which has nothing more to send.
    XCTAssertTrue(waitUntil(send, "isEnabled == false"), "The composer kept its text")
    shot("terminal-composer-sent")

    app.buttons["Back to the terminal"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Snippets"].firstMatch.waitForExistence(timeout: 5))
  }

  func testKeyBarSettings() {
    visit("visor://settings")
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))
    app.staticTexts["Terminal"].firstMatch.tap()

    let reset = app.buttons["Put the key bar back"].firstMatch
    let escape = app.buttons["Move Escape"].firstMatch

    // An earlier run may have left its own bar, which the simulator keeps.
    XCTAssertTrue(reveal(reset))
    reset.tap()

    for _ in 0..<3 where !escape.isHittable { app.swipeDown() }

    // A key moves to a part that may be empty, as dragging into one couldn't.
    XCTAssertTrue(waitUntil(escape, "value == 'Scrolls'"))
    escape.tap()
    app.buttons["Pin left"].firstMatch.tap()
    XCTAssertTrue(waitUntil(escape, "value == 'Pinned left'"), "Escape didn't move to the left")
    shot("terminal-settings")
    XCTAssertTrue(reveal(reset))
    reset.tap()
  }

  func testTerminalGlyphs() {
    app.launchArguments += ["-VisorOpen", "visor://terminal/sample"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Sample"].waitForExistence(timeout: 10))
    shot("terminal-sample")

    // The sample's first line is its prompt, so a long press there lands on text.
    app.textViews["Terminal"].firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.01))
      .press(forDuration: 0.8)

    let copy = app.descendants(matching: .any)["Copy"].firstMatch

    XCTAssertTrue(copy.waitForExistence(timeout: 5), "A long press didn't offer to copy")
    shot("terminal-selected")
    copy.tap()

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

    // A hold steers the arrows instead of opening the pad.
    let key = pad.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))

    key.press(forDuration: 0.6, thenDragTo: key.withOffset(CGVector(dx: 0, dy: -40)))
    XCTAssertFalse(app.buttons["Close the pad"].exists, "Steering opened the pad")
    pad.tap()
    XCTAssertTrue(app.buttons["Close the pad"].waitForExistence(timeout: 5))
    shot("terminal-pad")
    app.buttons["Close the pad"].firstMatch.tap()
  }

  /// A Rex terminal's panes, tabs and sessions, against a Visor whose Rex holds a session to try
  /// things on: `VISOR_REX` is a `visor://rex/<session>/<block>` link in it and `VISOR_SERVER` that
  /// Visor, for a demo started with `DEMO_REX_SERVER`. It splits a pane and closes it again.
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

    let close = app.buttons["Close the tabs"].firstMatch

    XCTAssertTrue(close.waitForExistence(timeout: 5))
    shot("rex-tabs")
    close.tap()

    // The session to try things on has two panes, which the title's layout switches between.
    let layout = app.otherElements["Panes"].firstMatch

    XCTAssertTrue(layout.waitForExistence(timeout: 5))
    let panes = { (count: Int) in
      self.app.descendants(matching: .any).matching(NSPredicate(format: "label ENDSWITH %@", "of \(count)")).firstMatch
    }

    layout.buttons.matching(NSPredicate(format: "isSelected == false")).firstMatch.tap()
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label ENDSWITH 'pane 2 of 2'")).firstMatch.waitForExistence(timeout: 5),
      "The title's layout didn't switch panes")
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
  /// demo was started with `DEMO_REX_SERVER` naming a throwaway one. From the list it starts a session,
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
  /// demo whose `DEMO_REX_SERVER` is a throwaway Rex (`VISOR_REX_EMPTY=1`). It starts the session, doesn't
  /// type to the agent, and closes the session after, leaving Rex as empty as it found it.
  func testAgentInRexWindow() throws {
    guard ProcessInfo.processInfo.environment["VISOR_REX_EMPTY"] == "1" else {
      throw XCTSkip("VISOR_REX_EMPTY says no Rex server of the test's own.")
    }

    let name = startRexSession()
    let agent = app.buttons.matching(
      NSPredicate(
        format: "label BEGINSWITH 'New ' AND NOT (label BEGINSWITH 'New window' OR label BEGINSWITH 'New Rex' "
          + "OR label BEGINSWITH 'New Visor')")
    ).firstMatch

    visit("visor://terminals")
    app.buttons["New"].firstMatch.tap()

    guard agent.waitForExistence(timeout: 5) else {
      closeRexSession(name)
      throw XCTSkip("The Visor has no agent CLIs to start.")
    }

    agent.tap()
    app.buttons["Home"].firstMatch.tap()

    let window = app.buttons["New window in \(name)"].firstMatch

    XCTAssertTrue(window.waitForExistence(timeout: 10))
    XCTAssertTrue(app.buttons["Visor shell"].exists)
    XCTAssertTrue(app.buttons["New Rex session"].exists)
    shot("agent-where")
    window.tap()
    XCTAssertTrue(waitUntil(rexTitle, "label CONTAINS 'tab 2'", timeout: 15))
    shot("agent-in-rex-window")
    closeRexSession(name)
  }

  /// A Rex session's long-press menu in the terminal list closes it after saying how many windows go,
  /// on a demo whose `DEMO_REX_SERVER` is a throwaway Rex (`VISOR_REX_EMPTY=1`).
  func testCloseRexSession() throws {
    guard ProcessInfo.processInfo.environment["VISOR_REX_EMPTY"] == "1" else {
      throw XCTSkip("VISOR_REX_EMPTY says no Rex server of the test's own.")
    }

    closeRexSession(startRexSession(), shots: true)
  }

  private var rexTitle: XCUIElement {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Rex:'")).firstMatch
  }

  /// Starts a Rex session from the terminal list's + and gives its name, from the title of the
  /// terminal it opens, like "Rex: quiet-meadow · tab 1 · shell".
  private func startRexSession() -> String {
    visit("visor://terminals")

    let new = app.buttons["New"].firstMatch

    XCTAssertTrue(new.waitForExistence(timeout: 10))
    new.tap()
    app.buttons["New Rex session"].firstMatch.tap()
    XCTAssertTrue(waitUntil(rexTitle, "label CONTAINS 'tab 1'", timeout: 15))

    return rexTitle.label.dropFirst("Rex: ".count).components(separatedBy: " · ")[0]
  }

  /// Closes a session from its row's long-press menu in the terminal list, and checks it's gone.
  private func closeRexSession(_ name: String, shots: Bool = false) {
    let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch

    visit("visor://terminals")
    XCTAssertTrue(row.waitForExistence(timeout: 10))
    row.press(forDuration: 1.2)

    let close = app.buttons["Close session"].firstMatch

    XCTAssertTrue(close.waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["New window here"].exists)
    XCTAssertTrue(app.buttons["Rename"].exists)
    if shots { shot("rex-session-menu") }
    close.tap()
    XCTAssertTrue(
      app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Its '")).firstMatch.waitForExistence(timeout: 5))
    if shots { shot("rex-session-close-confirm") }
    app.buttons["Close session"].firstMatch.tap()
    XCTAssertTrue(waitUntil(timeout: 10) { !row.exists }, "The closed session is still listed")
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
    // The key bar shows once the terminal has the keyboard.
    app.textViews["Terminal"].firstMatch.tap()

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
