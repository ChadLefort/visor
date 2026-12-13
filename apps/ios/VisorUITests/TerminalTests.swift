import XCTest

final class TerminalTests: DemoTestCase {
  func testRexLifecycle() async throws {
    try await RexSetup.closeAll()
    visit("visor://terminals", on: Demo.rexServer)
    XCTAssertTrue(
      app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'No Rex sessions on '")).firstMatch
        .waitForExistence(timeout: 10))

    let newWindow = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'New window in'")).firstMatch

    newHere.tap()
    XCTAssertTrue(app.buttons["New Rex session"].waitForExistence(timeout: 5))
    XCTAssertFalse(newWindow.exists)
    shot("rex-new-empty")
    app.buttons["New Rex session"].firstMatch.tap()
    XCTAssertTrue(waitUntil(rexTitle, "label CONTAINS 'tab 1'", timeout: 15))

    let name = rexTitle.label.dropFirst("Rex: ".count).components(separatedBy: " · ")[0]

    app.buttons["New"].firstMatch.tap()
    XCTAssertTrue(newWindow.waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["Split right"].exists)
    XCTAssertTrue(app.buttons["Split down"].exists)
    newWindow.tap()
    XCTAssertTrue(waitUntil(rexTitle, "label CONTAINS 'tab 2'", timeout: 10))

    app.navigationBars.buttons.firstMatch.tap()
    XCTAssertTrue(app.staticTexts["2 tabs"].waitForExistence(timeout: 10), "The session didn't list its second tab")
    newHere.tap()

    let pi = app.buttons["New Pi"].firstMatch

    XCTAssertTrue(pi.waitForExistence(timeout: 5), "The demo offered no stand-in Pi to start")
    pi.tap()
    app.buttons["Home"].firstMatch.tap()

    let agentWindow = app.buttons["New window in \(name)"].firstMatch

    XCTAssertTrue(agentWindow.waitForExistence(timeout: 10))
    XCTAssertTrue(app.buttons["Visor shell"].exists)
    XCTAssertTrue(app.buttons["New Rex session"].exists)
    shot("agent-where")
    agentWindow.tap()
    XCTAssertTrue(waitUntil(rexTitle, "label CONTAINS 'tab 3'", timeout: 15), "The agent didn't open in a new window")

    app.buttons["Snippets"].firstMatch.tap()
    app.buttons["Rex"].firstMatch.tap()
    XCTAssertTrue(app.buttons["split down"].waitForExistence(timeout: 5))
    app.buttons["split down"].firstMatch.tap()
    app.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(waitUntil(rexTitle, "label ENDSWITH ' of 2'", timeout: 10), "Splitting didn't add a pane")

    let onSecond = rexTitle.label.hasSuffix("pane 2 of 2")

    if onSecond { rexTitle.swipeRight() } else { rexTitle.swipeLeft() }

    XCTAssertTrue(
      waitUntil(rexTitle, "label ENDSWITH '\(onSecond ? "pane 1 of 2" : "pane 2 of 2")'"),
      "Swiping the title didn't switch panes")
    shot("rex-next-pane")

    app.buttons["Snippets"].firstMatch.tap()
    app.buttons["close pane"].firstMatch.tap()
    app.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(waitUntil(rexTitle, "NOT (label ENDSWITH ' of 2')", timeout: 10), "Closing the pane left it")

    app.navigationBars.buttons.firstMatch.tap()
    closeRexSession(name)
  }

  func testLinkedPaneOpensInPlace() throws {
    try visitLinkedTerminals()

    let shown = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Visor, ' AND label ENDSWITH ' sessions'"))
      .firstMatch
    let glados = labelled("GLaDOS,")
    let shell = app.buttons["New Visor shell"].firstMatch

    XCTAssertTrue(glados.waitForExistence(timeout: 30), "GLaDOS's section didn't show")
    XCTAssertTrue(shell.waitForExistence(timeout: 10), "The Visor without Rex offered no shell")
    shown.tap()
    XCTAssertTrue(shell.waitForNonExistence(timeout: 5), "Folding the section left its note")
    app.buttons["New on GLaDOS"].firstMatch.tap()
    shot("machine-new-menu")
    shell.tap()
    XCTAssertTrue(app.textViews["Terminal"].firstMatch.waitForExistence(timeout: 15), "GLaDOS's shell didn't open")
    app.navigationBars.buttons.firstMatch.tap()

    let tab = app.buttons.matching(NSPredicate(format: "label CONTAINS 'gemini' AND label CONTAINS '1 pane'"))
      .firstMatch

    XCTAssertTrue(reveal(tab), "GLaDOS's fixture session didn't list its tab")
    tab.tap()
    XCTAssertTrue(waitUntil(rexTitle, "label CONTAINS 'fixture · tab 2'", timeout: 15), "The pane didn't open")
    XCTAssertFalse(app.staticTexts["The pane closed"].exists)
    XCTAssertFalse(app.staticTexts["The terminal didn't start"].exists)
    shot("linked-rex-pane")

    app.navigationBars.buttons.firstMatch.tap()
    XCTAssertTrue(shown.waitForExistence(timeout: 10), "The shown Visor's section is gone")
    XCTAssertTrue(app.buttons["visor-switcher"].label.contains("This Visor"), "The app switched to the other Visor")
    XCTAssertTrue(glados.waitForExistence(timeout: 10))
    XCTAssertLessThan(shown.frame.minY, glados.frame.minY, "The shown Visor's section isn't first")

    let pane = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Pane claude · test-chamber'")).firstMatch

    XCTAssertTrue(reveal(pane), "GLaDOS's fixture session didn't list its Claude Code pane")
    pane.tap()

    let chat = app.buttons["Open claude chat view"].firstMatch

    XCTAssertTrue(chat.waitForExistence(timeout: 15), "The pane offered no chat view")
    chat.tap()

    let reply = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'cooling on GLaDOS'")).firstMatch

    XCTAssertTrue(reply.waitForExistence(timeout: 15), "The chat didn't show GLaDOS's transcript")

    let field = app.textFields["Message Claude Code"].firstMatch
    let message = "Save me a slice \(UUID().uuidString.prefix(8))"

    XCTAssertTrue(field.waitForExistence(timeout: 5))
    field.tap()
    field.typeText(message)
    app.buttons["Send"].firstMatch.tap()

    let sent = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", message)).firstMatch

    XCTAssertTrue(sent.waitForExistence(timeout: 15), "The message didn't show")
    XCTAssertTrue(app.staticTexts["Queued"].waitForExistence(timeout: 15), "GLaDOS didn't queue the message")
    shot("linked-rex-chat-sent")
  }

  func testVisorShell() {
    visit("visor://terminals")

    let shell = app.buttons["New Visor shell"].firstMatch

    XCTAssertTrue(shell.waitForExistence(timeout: 15), "The Visor without Rex offered no shell")
    shell.tap()
    XCTAssertTrue(app.textViews["Terminal"].firstMatch.waitForExistence(timeout: 15), "The shell didn't open")

    app.buttons["Write a message"].firstMatch.tap()

    let field = app.textFields["Write to the terminal"].firstMatch
    let send = app.buttons["Send"].firstMatch

    XCTAssertTrue(field.waitForExistence(timeout: 5))
    field.typeText("echo composed")
    send.tap()
    XCTAssertTrue(waitUntil(send, "isEnabled == false"), "The composer kept its text")
    app.buttons["Back to the terminal"].firstMatch.tap()

    let snippets = app.buttons["Snippets"].firstMatch

    XCTAssertTrue(snippets.waitForExistence(timeout: 5))
    snippets.tap()
    app.buttons["Agents"].firstMatch.tap()

    let pi = app.buttons["New Pi"].firstMatch

    XCTAssertTrue(pi.waitForExistence(timeout: 5), "The demo offered no stand-in Pi to start")
    shot("agents-tiles")
    pi.tap()
    XCTAssertTrue(app.buttons["Home"].waitForExistence(timeout: 5))
    app.buttons["Home"].firstMatch.tap()

    let started = app.buttons["Terminal"].firstMatch

    XCTAssertTrue(started.waitForExistence(timeout: 15), "The agent's shell didn't start")
    started.tap()
    app.buttons["End shell"].firstMatch.tap()
    XCTAssertTrue(app.staticTexts["The shell ended"].waitForExistence(timeout: 10))
  }

  private var rexTitle: XCUIElement {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Rex:'")).firstMatch
  }

  private var newHere: XCUIElement {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'New on '")).firstMatch
  }

  private func closeRexSession(_ name: String) {
    let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch

    XCTAssertTrue(row.waitForExistence(timeout: 10))
    row.press(forDuration: 1.2)

    let close = app.buttons["Close session"].firstMatch

    XCTAssertTrue(close.waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["New window here"].exists)
    XCTAssertTrue(app.buttons["Rename"].exists)
    close.tap()
    XCTAssertTrue(
      app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Its '")).firstMatch.waitForExistence(timeout: 5))
    app.buttons["Close session"].firstMatch.tap()
    XCTAssertTrue(waitUntil(timeout: 10) { !row.exists }, "The closed session is still listed")
  }
}

extension DemoTestCase {
  func visitLinkedTerminals(on server: String = Demo.server) throws {
    let linked = try XCTUnwrap(Demo.linkedServer, "Run the UI tests with bun run ios:ui, which starts GLaDOS's demo.")

    visit("visor://terminals", ["-VisorLinkedServer", linked], on: server)
  }
}
