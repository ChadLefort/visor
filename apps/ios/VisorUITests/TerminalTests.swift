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

    let bar = app.navigationBars["Terminal"]

    // oxlint-disable-next-line visor/comments
    // XCUITest calls a row under the status bar hittable, and a tap there scrolls the list to the top instead.
    for _ in 0..<3 where !escape.exists || escape.frame.minY < bar.frame.maxY { app.swipeDown() }

    XCTAssertTrue(waitUntil(escape, "value == 'Scrolls'"))
    escape.tap()

    let pin = app.buttons["Pin left"].firstMatch

    XCTAssertTrue(hittable(pin), "Escape's menu never opened")
    pin.tap()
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

    let panes = { (count: Int) in
      self.app.descendants(matching: .any).matching(NSPredicate(format: "label ENDSWITH %@", "of \(count)")).firstMatch
    }
    let onSecond = title.label.hasSuffix("pane 2 of 2")

    if onSecond { title.swipeRight() } else { title.swipeLeft() }

    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label ENDSWITH %@", onSecond ? "pane 1 of 2" : "pane 2 of 2"))
        .firstMatch
        .waitForExistence(timeout: 5),
      "Swiping the title didn't switch panes")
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

  // oxlint-disable-next-line visor/comments
  /// A Visor shell opens from the note under a machine without Rex, and from another machine's +.
  func testOpensAVisorShell() throws {
    try visitLinkedTerminals()

    let shown = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Visor, ' AND label ENDSWITH ' sessions'"))
      .firstMatch
    let shell = app.buttons["New Visor shell"].firstMatch
    let terminal = app.textViews["Terminal"].firstMatch

    XCTAssertTrue(shell.waitForExistence(timeout: 30), "The Visor without Rex offered no shell")
    shell.tap()
    XCTAssertTrue(terminal.waitForExistence(timeout: 15), "The shell didn't open")

    app.navigationBars.buttons.firstMatch.tap()
    XCTAssertTrue(shown.waitForExistence(timeout: 10))
    shown.tap()
    XCTAssertTrue(shell.waitForNonExistence(timeout: 5), "Folding the section left its note")
    app.buttons["New on GLaDOS"].firstMatch.tap()
    shot("machine-new-menu")
    shell.tap()
    XCTAssertTrue(terminal.waitForExistence(timeout: 15), "GLaDOS's shell didn't open")
  }

  // oxlint-disable-next-line visor/comments
  /// Another Visor's pane opens in place, through that Visor. `VISOR_SERVER` is a demo started with
  /// `--linked` and no Rex, and `VISOR_LINKED_SERVER` a second demo started with `--rex-fixture`, which
  /// the app reaches for the stand-in GLaDOS, so a pane opened through the shown Visor fails.
  func testLinkedPaneOpensInPlace() throws {
    try visitLinkedTerminals()

    let shown = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Visor, ' AND label ENDSWITH ' sessions'"))
      .firstMatch
    let glados = labelled("GLaDOS,")
    let tab = app.buttons.matching(NSPredicate(format: "label CONTAINS 'gemini' AND label CONTAINS '1 pane'"))
      .firstMatch

    XCTAssertTrue(glados.waitForExistence(timeout: 30), "GLaDOS's section didn't show")
    XCTAssertTrue(reveal(tab), "GLaDOS's fixture session didn't list its tab")
    shot("linked-rex")
    tab.tap()

    XCTAssertTrue(waitUntil(rexTitle, "label CONTAINS 'fixture · tab 2'", timeout: 15), "The pane didn't open")
    XCTAssertFalse(app.staticTexts["The pane closed"].waitForExistence(timeout: 3))
    XCTAssertFalse(app.staticTexts["The terminal didn't start"].exists)
    shot("linked-rex-pane")

    app.navigationBars.buttons.firstMatch.tap()
    XCTAssertTrue(shown.waitForExistence(timeout: 10), "The shown Visor's section is gone")
    XCTAssertTrue(app.buttons["visor-switcher"].label.contains("This Visor"), "The app switched to the other Visor")
    XCTAssertTrue(glados.waitForExistence(timeout: 10))
    XCTAssertLessThan(shown.frame.minY, glados.frame.minY, "The shown Visor's section isn't first")
  }

  // oxlint-disable-next-line visor/comments
  /// Another Visor's split tab shows its pane map, and a pane picked from the map opens through that Visor.
  func testPicksAPaneFromAnotherVisorsMap() throws {
    try visitLinkedTerminals()

    let map = labelled("Panes:")

    XCTAssertTrue(labelled("GLaDOS,").waitForExistence(timeout: 30), "GLaDOS's section didn't show")
    XCTAssertTrue(reveal(map), "GLaDOS's split tab showed no pane map")
    map.press(forDuration: 1)

    let logs = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'logs,'")).firstMatch

    XCTAssertTrue(logs.waitForExistence(timeout: 5), "Holding the map didn't show its panes")
    shot("linked-pane-peek")
    logs.tap()

    XCTAssertTrue(
      waitUntil(rexTitle, "label CONTAINS 'fixture · tab 1 · logs'", timeout: 15),
      "The picked pane didn't open")
    XCTAssertFalse(app.staticTexts["The pane closed"].waitForExistence(timeout: 3))
  }

  // oxlint-disable-next-line visor/comments
  /// Another Visor's agent pane chats through that Visor. The second demo's Claude Code pane reads a
  /// transcript seeded in that demo's own home, so a chat opened through the shown Visor shows none of it.
  func testLinkedPaneChats() throws {
    try visitLinkedTerminals(["-terminalOpenAgentsInChat", "NO"])

    let pane = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Pane claude · test-chamber'")).firstMatch

    XCTAssertTrue(labelled("GLaDOS,").waitForExistence(timeout: 30), "GLaDOS's section didn't show")
    XCTAssertTrue(reveal(pane), "GLaDOS's fixture session didn't list its Claude Code pane")
    pane.tap()

    let chat = app.buttons["Open claude chat view"].firstMatch

    XCTAssertTrue(chat.waitForExistence(timeout: 15), "The pane offered no chat view")
    chat.tap()

    let reply = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'cooling on GLaDOS'")).firstMatch

    XCTAssertTrue(reply.waitForExistence(timeout: 15), "The chat didn't show GLaDOS's transcript")
    shot("linked-rex-chat")

    let field = app.textFields["Message Claude Code"].firstMatch
    let message = "Save me a slice \(UUID().uuidString.prefix(8))"

    XCTAssertTrue(field.waitForExistence(timeout: 5))

    field.tap()
    field.typeText(message)
    app.buttons["Send"].firstMatch.tap()

    let queued = app.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS %@ AND label CONTAINS 'Queued'", message)).firstMatch

    XCTAssertTrue(queued.waitForExistence(timeout: 15), "GLaDOS didn't queue the message")
    shot("linked-rex-chat-sent")
  }

  func testPaneMapSlideToPick() throws {
    guard let link = ProcessInfo.processInfo.environment["VISOR_REX"] else {
      throw XCTSkip("VISOR_REX names no Rex terminal to open.")
    }

    visit("visor://terminals")
    slideToOtherPane()

    visit(link)
    XCTAssertTrue(rexTitle.waitForExistence(timeout: 15))
    rexTitle.tap()
    slideToOtherPane()
  }

  private func slideToOtherPane() {
    let map = labelled("Panes:")

    XCTAssertTrue(map.waitForExistence(timeout: 15))

    let onFirst = map.label.hasSuffix("pane 1 of 2")
    let screen = app.frame
    let width = min(460, screen.width - 48)
    let corner = CGVector(dx: width / 4, dy: width / 1.6 / 4)
    let target = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      .withOffset(onFirst ? corner : CGVector(dx: -corner.dx, dy: -corner.dy))

    map.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      .press(forDuration: 0.6, thenDragTo: target, withVelocity: .slow, thenHoldForDuration: 0.3)
    XCTAssertTrue(
      waitUntil(rexTitle, "label ENDSWITH '\(onFirst ? "pane 2 of 2" : "pane 1 of 2")'", timeout: 10),
      "Letting go over the other pane didn't open it")
  }

  /// Expects `VISOR_REX_EMPTY=1` against a demo started with a throwaway `DEMO_REX_SERVER`.
  func testNewRexTerminals() throws {
    guard ProcessInfo.processInfo.environment["VISOR_REX_EMPTY"] == "1" else {
      throw XCTSkip("VISOR_REX_EMPTY says no Rex server of the test's own.")
    }

    visit("visor://terminals")
    XCTAssertTrue(app.staticTexts["No Rex sessions yet. Start one with +."].waitForExistence(timeout: 10))

    let newWindow = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'New window in'")).firstMatch

    newHere.tap()
    XCTAssertTrue(app.buttons["New Rex session"].waitForExistence(timeout: 5))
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
    newHere.tap()
    XCTAssertTrue(newWindow.waitForExistence(timeout: 5))
    shot("rex-new-with-session")
    newWindow.tap()
    XCTAssertTrue(waitUntil(title, "label CONTAINS 'tab 3'", timeout: 15))
  }

  func testAgentInRexWindow() throws {
    guard ProcessInfo.processInfo.environment["VISOR_REX_EMPTY"] == "1" else {
      throw XCTSkip("VISOR_REX_EMPTY says no Rex server of the test's own.")
    }

    let name = startRexSession()

    visit("visor://terminals")
    newHere.tap()

    guard agentItem.waitForExistence(timeout: 5) else {
      closeRexSession(name)
      throw XCTSkip("The Visor has no agent CLIs to start.")
    }

    agentItem.tap()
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

  func testCloseRexSession() throws {
    guard ProcessInfo.processInfo.environment["VISOR_REX_EMPTY"] == "1" else {
      throw XCTSkip("VISOR_REX_EMPTY says no Rex server of the test's own.")
    }

    closeRexSession(startRexSession(), shots: true)
  }

  private var rexTitle: XCUIElement {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Rex:'")).firstMatch
  }

  private var newHere: XCUIElement {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'New on '")).firstMatch
  }

  private var agentItem: XCUIElement {
    app.buttons.matching(
      NSPredicate(
        format: "label BEGINSWITH 'New ' AND NOT (label BEGINSWITH 'New window' OR label BEGINSWITH 'New Rex' "
          + "OR label BEGINSWITH 'New Visor' OR label BEGINSWITH 'New on ')")
    ).firstMatch
  }

  private func startRexSession() -> String {
    visit("visor://terminals")
    XCTAssertTrue(newHere.waitForExistence(timeout: 10))
    newHere.tap()
    app.buttons["New Rex session"].firstMatch.tap()
    XCTAssertTrue(waitUntil(rexTitle, "label CONTAINS 'tab 1'", timeout: 15))

    return rexTitle.label.dropFirst("Rex: ".count).components(separatedBy: " · ")[0]
  }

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

  func testAgents() throws {
    visit("visor://terminals")

    guard newHere.waitForExistence(timeout: 10) else { throw XCTSkip("The Visor has no agent CLIs to start.") }

    newHere.tap()

    guard agentItem.waitForExistence(timeout: 5) else { throw XCTSkip("The Visor has no agent CLIs to start.") }

    shot("agents-new-menu")

    visit("visor://terminal/home")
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

extension DemoTestCase {
  // oxlint-disable-next-line visor/comments
  /// `kept` names the Terminals settings left as the phone has them, since a launch argument overrides what the
  /// app saves.
  func visitLinkedTerminals(_ arguments: [String] = [], keeping kept: Set<String> = []) throws {
    guard let linked = ProcessInfo.processInfo.environment["VISOR_LINKED_SERVER"] else {
      throw XCTSkip("VISOR_LINKED_SERVER names no second demo serving a fixture Rex.")
    }

    let reset = [
      "terminalFoldedRexHosts", "terminalRexHostFilters", "terminalCollapsedRexSessions", "terminalRexHostOrder",
    ]
    .filter { !kept.contains($0) }.flatMap { ["-\($0)", ""] }

    visit("visor://terminals", ["-VisorLinkedServer", linked] + reset + arguments)
  }
}
