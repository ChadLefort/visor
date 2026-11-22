import XCTest

/// Walks the app against `bun run dev:demo`, the way the owner would, and keeps a screenshot of
/// each screen in `VISOR_SHOTS` when it's set, to compare with the design canvas.
final class Tour: XCTestCase {
  private var app: XCUIApplication!
  /// The demo to walk: the shared one, or `TEST_RUNNER_VISOR_SERVER` for one that may take writes.
  private let server = ProcessInfo.processInfo.environment["VISOR_SERVER"] ?? "http://127.0.0.1:3142"

  override func setUp() {
    continueAfterFailure = true
    app = XCUIApplication()
    app.launchArguments = ["-VisorServer", server]
    addUIInterruptionMonitor(withDescription: "Permissions") { alert in
      alert.buttons["Allow"].firstMatch.tap()

      return true
    }
  }

  private func shot(_ name: String) {
    let image = XCUIScreen.main.screenshot()
    let attachment = XCTAttachment(screenshot: image)

    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)

    if let folder = ProcessInfo.processInfo.environment["VISOR_SHOTS"] {
      try? image.pngRepresentation.write(to: URL(fileURLWithPath: folder).appending(path: "\(name).png"))
    }
  }

  func testHomeAndChats() {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    shot("tour-home")

    app.buttons["Sidebar"].firstMatch.tap()
    sleep(1)
    shot("tour-sidebar")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    sleep(1)
    app.tabBars.buttons["Chats"].tap()
    XCTAssertTrue(app.navigationBars["Chats"].waitForExistence(timeout: 5))
    shot("tour-chats")
  }

  func testConversationSheetsAndMenus() {
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-428"]
    app.launch()

    let compose = app.buttons["composer-field"]

    XCTAssertTrue(compose.waitForExistence(timeout: 15))
    shot("tour-dock")
    app.swipeDown()
    sleep(1)
    shot("tour-dock-scrolled")
    compose.tap()
    shot("tour-compose")

    let model = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Model'")).firstMatch

    XCTAssertTrue(model.waitForExistence(timeout: 5))
    model.tap()
    shot("tour-model-picker")
    app.buttons["Close"].firstMatch.tap()

    let context = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Context'")).firstMatch

    XCTAssertTrue(context.waitForExistence(timeout: 5))
    context.tap()
    shot("tour-context")
    app.buttons["Close"].firstMatch.tap()

    let usage = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Usage'")).firstMatch

    XCTAssertTrue(usage.waitForExistence(timeout: 5))
    usage.tap()
    shot("tour-usage")
    app.buttons["Close"].firstMatch.tap()

    let add = app.buttons["Add attachment"].firstMatch

    XCTAssertTrue(add.waitForExistence(timeout: 5))
    add.tap()
    shot("tour-plus-menu")
  }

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
    sleep(1)
    shot("link-picker-suggestions")

    search.tap()
    search.typeText("TEST-415")

    let ticket = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'TEST-415'")).firstMatch

    XCTAssertTrue(ticket.waitForExistence(timeout: 10))
    XCTAssertTrue(app.staticTexts["Pull requests"].waitForExistence(timeout: 10))
    shot("link-picker-search")

    ticket.tap()
    wait(for: [expectation(for: NSPredicate(format: "isSelected == true"), evaluatedWith: ticket)], timeout: 10)
    shot("link-picker-linked")

    ticket.tap()
    wait(for: [expectation(for: NSPredicate(format: "isSelected == false"), evaluatedWith: ticket)], timeout: 10)
  }

  func testToolSheetSideChatAndSearch() {
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-428"]
    app.launch()

    let batch = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Read a file'")).firstMatch

    if batch.waitForExistence(timeout: 15) {
      batch.tap()

      let call = app.staticTexts["README.md"].firstMatch

      if call.waitForExistence(timeout: 5) {
        call.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()

        let close = app.buttons["Close"].firstMatch

        if close.waitForExistence(timeout: 5) {
          sleep(1)
          shot("tour-tool-sheet")
          close.tap()
        }
      }
    }

    if !app.buttons["composer-field"].waitForExistence(timeout: 3) {
      app.swipeDown(velocity: .fast)
    }

    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 5))
    app.buttons["composer-field"].tap()
    app.typeText("/btw does the redirect ever hang?")
    shot("tour-slash-typed")
    app.buttons["Send"].tap()
    sleep(4)
    shot("tour-btw")
    app.swipeDown(velocity: .fast)

    app.terminate()
    app.launchArguments = ["-VisorServer", server]
    app.launch()

    let goTo = app.buttons["palette"].firstMatch

    XCTAssertTrue(goTo.waitForExistence(timeout: 15))
    goTo.tap()
    XCTAssertTrue(app.searchFields.firstMatch.waitForExistence(timeout: 5))
    shot("tour-palette")
    app.searchFields.firstMatch.tap()
    app.typeText("login")
    sleep(1)
    shot("tour-search")
  }

  // A file the owner sent shows as a chip, not the server's path.
  func testFileChip() {
    let id = "0123456789abcdef0123456789abcdef"

    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-431"]
    app.launchEnvironment["VisorDraft"] = "Here's the log.\n\n📎 build.log (2.0 KB) /p/uploads/\(id)/build.log"
    app.launch()

    let send = app.buttons["Send"]

    XCTAssertTrue(send.waitForExistence(timeout: 15))
    send.tap()
    XCTAssertTrue(app.staticTexts["build.log"].waitForExistence(timeout: 10))
    shot("tour-file-chip")
  }

  func testSettingsAndBot() {
    app.launchArguments += ["-VisorOpen", "visor://settings"]
    app.launch()
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))
    shot("tour-settings")

    for row in ["Appearance", "Persona", "Heartbeat", "Crons", "Connectors"] {
      let cell = app.buttons[row].firstMatch.exists ? app.buttons[row].firstMatch : app.staticTexts[row].firstMatch

      guard cell.waitForExistence(timeout: 3) else { continue }

      if !cell.isHittable { app.swipeUp() }

      cell.tap()
      shot("tour-\(row.lowercased())")
      app.navigationBars.buttons.firstMatch.tap()
    }
  }

  // Every other screen, each opened straight from a link, for the polish pass.
  private func visit(_ url: String, show: String? = nil, _ name: String, wait: TimeInterval = 3) {
    app.terminate()
    app.launchArguments = ["-VisorServer", server, "-VisorOpen", url] + (show.map { ["-VisorShow", $0] } ?? [])
    app.launch()
    sleep(UInt32(wait))
    shot(name)
  }

  func testSentinel() {
    visit("visor://home", "sentinel-home-typing", wait: 1)
    sleep(2)
    shot("sentinel-home-read")
    visit("visor://sentinel", "sentinel-screen", wait: 3)
  }

  func testPaletteFromALink() {
    app.launchArguments += ["-VisorOpen", "visor://search"]
    app.launch()
    XCTAssertTrue(app.searchFields.firstMatch.waitForExistence(timeout: 15))
    shot("palette-link")
  }

  func testHomeCards() {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    sleep(2)
    shot("home-cards-default")

    let customize = app.buttons["Customize Home"].firstMatch

    for _ in 0..<4 where !customize.isHittable { app.swipeUp() }

    XCTAssertTrue(customize.waitForExistence(timeout: 5))
    customize.tap()
    XCTAssertTrue(app.navigationBars["Customize Home"].waitForExistence(timeout: 5))
    shot("home-customize")

    for kind in ["clock", "working", "weather", "server", "containers"] {
      let add = app.buttons["add-\(kind)"].firstMatch

      for _ in 0..<3 where !add.isHittable { app.swipeUp() }

      if add.isEnabled, add.isHittable {
        add.tap()
        sleep(1)
      }
    }

    app.swipeDown()
    app.swipeDown()
    sleep(1)
    shot("home-customize-added")

    app.navigationBars.buttons.firstMatch.tap()
    sleep(3)

    for index in 1...4 {
      shot("home-cards-\(index)")
      app.swipeUp()
      sleep(1)
    }

    // Put Home back as the demo had it, for the other tours.
    for _ in 0..<4 where !customize.isHittable { app.swipeUp() }

    customize.tap()

    let reset = app.buttons["Put back the default cards"].firstMatch

    for _ in 0..<5 where !reset.isHittable { app.swipeUp() }

    reset.tap()
    sleep(1)
  }

  private var springboard: XCUIApplication { XCUIApplication(bundleIdentifier: "com.apple.springboard") }
  private var island: XCUICoordinate { springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.025)) }

  // Notification Center shows Live Activities as the Lock Screen does.
  private func lockScreenShot(_ name: String) {
    springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.005))
      .press(forDuration: 0.1, thenDragTo: springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.7)))
    sleep(2)
    shot(name)
    XCUIDevice.shared.press(.home)
    sleep(1)
  }

  func testQuickAskIsland() {
    app.launchArguments += ["-VisorQuickAskDemo", "YES"]
    launchPastIconNote()
    XCUIDevice.shared.press(.home)
    sleep(2)
    shot("island-listening")

    island.press(forDuration: 1.2)
    sleep(1)
    shot("island-listening-expanded")
    sleep(8)
    shot("island-thinking")
    island.press(forDuration: 1.2)
    sleep(1)
    shot("island-thinking-expanded")
    sleep(3)
    island.press(forDuration: 1.2)
    sleep(1)
    shot("island-speaking-expanded")
    XCUIDevice.shared.press(.home)
    sleep(1)
    shot("island-speaking")
    lockScreenShot("island-ask-lock")
  }

  // Launches, then dismisses the system's note that the icon followed a change of theme.
  private func launchPastIconNote() {
    app.launch()

    let changed = springboard.alerts.buttons["OK"].firstMatch

    if changed.waitForExistence(timeout: 3) { changed.tap() }
  }

  /// The runs' Live Activity with stand-in runs: one working, a chat, several, more than it has rows
  /// for, and one waiting on the owner.
  func testRunsIsland() {
    for demo in ["working", "chat", "many", "crowd", "needs"] {
      app.launchArguments = ["-VisorServer", server, "-VisorActivityDemo", demo]
      launchPastIconNote()
      sleep(3)
      XCUIDevice.shared.press(.home)
      sleep(2)
      shot("island-\(demo)")
      island.press(forDuration: 1.2)
      sleep(1)
      shot("island-\(demo)-expanded")
      XCUIDevice.shared.press(.home)
      sleep(1)
      lockScreenShot("island-\(demo)-lock")
      app.terminate()
    }
  }

  /// A Live Activity's Reply opens the conversation with its composer ready, since an intent there
  /// can't take text.
  func testReplyOpensTheComposer() {
    app.launchArguments += ["-VisorOpen", "visor://reply/TEST-428"]
    launchPastIconNote()

    let focused = app.descendants(matching: .any).matching(NSPredicate(format: "hasKeyboardFocus == true")).firstMatch

    XCTAssertTrue(focused.waitForExistence(timeout: 15))
    sleep(1)
    shot("island-reply-composer")
  }

  /// A light theme on the island's black, which keeps its own text readable.
  func testRunsIslandInALightTheme() {
    app.launchArguments += ["-VisorActivityDemo", "needs", "-themeOverride", "github-light"]
    launchPastIconNote()
    sleep(3)
    XCUIDevice.shared.press(.home)
    sleep(2)
    island.press(forDuration: 1.2)
    sleep(1)
    shot("island-needs-light-expanded")
    XCUIDevice.shared.press(.home)
    sleep(1)
    lockScreenShot("island-needs-light-lock")
  }

  /// StandBy can't be reached in the simulator, so the app draws its layout full screen, turned on its
  /// side as the phone would be.
  func testStandBy() {
    for (demo, theme) in [("needs", "one-dark"), ("many", "github-light"), ("crowd", "one-dark")] {
      app.launchArguments = [
        "-VisorServer", server, "-VisorActivityDemo", demo, "-VisorStandByDemo", "YES", "-themeOverride", theme,
      ]
      launchPastIconNote()
      sleep(3)
      shot("standby-\(demo)-\(theme)")
      app.terminate()
    }
  }

  func testTerminalComposer() {
    app.launchArguments += ["-VisorOpen", "visor://terminal/sample"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Sample"].waitForExistence(timeout: 10))
    sleep(1)
    shot("terminal-bar")

    app.buttons["Write a message"].firstMatch.tap()

    let field = app.textFields["Write to the terminal"].firstMatch

    XCTAssertTrue(field.waitForExistence(timeout: 5))
    field.typeText("look at this")
    sleep(1)
    shot("terminal-composer")

    app.buttons["Send"].firstMatch.tap()
    sleep(2)
    shot("terminal-composer-sent")

    app.buttons["Back to the terminal"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Snippets"].firstMatch.waitForExistence(timeout: 5))
  }

  func testTerminalGlyphs() {
    app.launchArguments += ["-VisorOpen", "visor://terminal/sample"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Sample"].waitForExistence(timeout: 10))
    sleep(2)
    shot("terminal-sample")

    let snippets = app.buttons["Snippets"].firstMatch

    XCTAssertTrue(snippets.waitForExistence(timeout: 5))
    snippets.tap()
    XCTAssertTrue(app.buttons["Shell"].waitForExistence(timeout: 5))
    // The group shown last is kept, so another tour may have left Agents or Rex.
    app.buttons["Shell"].tap()
    XCTAssertTrue(app.buttons["status"].waitForExistence(timeout: 5))
    sleep(1)
    shot("terminal-snippets")
    snippets.tap()

    let pad = app.buttons["Arrow pad"].firstMatch

    XCTAssertTrue(pad.waitForExistence(timeout: 5))
    pad.tap()
    XCTAssertTrue(app.buttons["Close the pad"].waitForExistence(timeout: 5))
    sleep(1)
    shot("terminal-pad")
    app.buttons["Close the pad"].firstMatch.tap()
  }

  /// A chat with a picture and attached files, and a reply with headings, lists and a picture on the
  /// Mac: `VISOR_MEDIA_CHAT` and `VISOR_BRIEFING_CHAT` name them.
  func testMedia() throws {
    let environment = ProcessInfo.processInfo.environment

    guard let media = environment["VISOR_MEDIA_CHAT"], let briefing = environment["VISOR_BRIEFING_CHAT"] else {
      throw XCTSkip("VISOR_MEDIA_CHAT and VISOR_BRIEFING_CHAT name no chats to open.")
    }

    app.launchArguments += ["-VisorOpen", "visor://chat/\(briefing)"]
    app.launch()

    XCTAssertTrue(app.staticTexts["☕ Home"].waitForExistence(timeout: 15))
    shot("media-briefing")
    app.swipeUp()
    sleep(1)
    shot("media-briefing-more")

    let picture = app.buttons["Open the picture"].firstMatch

    // Other tours add to the chat, so the picture may be further up.
    for _ in 0..<6 where !picture.exists || picture.frame.minY < 200 { app.swipeDown() }

    XCTAssertTrue(picture.waitForExistence(timeout: 5))
    picture.tap()
    XCTAssertTrue(app.buttons["Copy"].waitForExistence(timeout: 5))
    shot("media-viewer")
    app.buttons["Close"].firstMatch.tap()

    app.terminate()
    app.launchArguments = ["-VisorServer", server, "-VisorOpen", "visor://chat/\(media)"]
    app.launch()

    let notes = app.buttons["Open chamber notes.txt"].firstMatch

    XCTAssertTrue(notes.waitForExistence(timeout: 15))
    shot("media-message")
    app.swipeDown()
    sleep(1)
    shot("media-message-top")
    notes.tap()
    sleep(4)
    XCTAssertTrue(
      app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Chamber 09'")).firstMatch.waitForExistence(
        timeout: 5))
    shot("media-file-text")
    app.buttons["Close"].firstMatch.tap()

    let memo = app.buttons["Open memo.m4a"].firstMatch

    XCTAssertTrue(memo.waitForExistence(timeout: 5))
    memo.tap()

    let play = app.buttons["Play memo.m4a"]

    XCTAssertTrue(play.waitForExistence(timeout: 5))
    play.tap()
    sleep(2)
    shot("media-file-audio")
    app.buttons["Close"].firstMatch.tap()

    // The demo's chamber research reads the design's mockup, which shows above its call.
    app.terminate()
    app.launchArguments = ["-VisorServer", server, "-VisorOpen", "visor://chat/TEST-436"]
    app.launch()
    sleep(6)

    for _ in 0..<6 where !app.buttons["Open the picture"].firstMatch.isHittable { app.swipeDown() }

    shot("media-tool-picture")
  }

  /// The sign-in screen lists the Visors sharing on this network and keeps the code to scan.
  func testSignInNearby() {
    app.launchArguments = []
    app.launch()

    XCTAssertTrue(app.staticTexts["On this network"].waitForExistence(timeout: 15))
    XCTAssertTrue(app.buttons["Scan the code from Add a phone"].exists)
    _ = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Sign in to '")).firstMatch.waitForExistence(
      timeout: 8)
    shot("sign-in-nearby")
  }

  /// A Rex terminal's panes, tabs and sessions, against a Visor whose Rex holds a session to try
  /// things on: `VISOR_REX` is a `visor://rex/<session>/<block>` link in it and `VISOR_SERVER` that
  /// Visor, for a demo started with `REX_SERVER`. It splits a pane and closes it again.
  func testRex() throws {
    let environment = ProcessInfo.processInfo.environment

    guard let link = environment["VISOR_REX"] else { throw XCTSkip("VISOR_REX names no Rex terminal to open.") }

    app.launchArguments = ["-VisorServer", environment["VISOR_SERVER"] ?? "http://127.0.0.1:3142", "-VisorOpen", link]
    app.launch()

    let title = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Rex:'")).firstMatch

    XCTAssertTrue(title.waitForExistence(timeout: 15))
    sleep(2)
    shot("rex-terminal")
    title.tap()
    XCTAssertTrue(app.buttons["All sessions"].waitForExistence(timeout: 5))
    shot("rex-menu")
    app.buttons["All sessions"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Done"].waitForExistence(timeout: 5))
    sleep(1)
    shot("rex-switcher")
    app.buttons["Done"].firstMatch.tap()

    // The session to try things on has two panes, so the floating switcher moves between them. The
    // bar's Panes key brings it out if an earlier run closed it.
    let next = app.buttons["Next pane"].firstMatch

    if !next.waitForExistence(timeout: 5) { app.buttons["Panes"].firstMatch.tap() }

    XCTAssertTrue(next.waitForExistence(timeout: 5))
    next.tap()
    sleep(2)
    shot("rex-next-pane")

    let panes = { (count: Int) in
      self.app.descendants(matching: .any).matching(NSPredicate(format: "label ENDSWITH %@", "of \(count)")).firstMatch
    }

    app.buttons["Snippets"].firstMatch.tap()
    app.buttons["Rex"].firstMatch.tap()
    XCTAssertTrue(app.buttons["split down"].waitForExistence(timeout: 5))
    shot("rex-actions")
    app.buttons["split down"].firstMatch.tap()
    sleep(3)
    shot("rex-split")
    app.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(panes(3).waitForExistence(timeout: 10))
    app.buttons["Snippets"].firstMatch.tap()
    app.buttons["close pane"].firstMatch.tap()
    sleep(3)
    shot("rex-closed")
    app.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(panes(2).waitForExistence(timeout: 10))
  }

  /// New agent terminals: the Agents group's tiles and the terminal list's +. It starts the first agent
  /// at home, without typing to it, and ends that shell after its screenshot.
  func testAgents() throws {
    let environment = ProcessInfo.processInfo.environment

    app.launchArguments = [
      "-VisorServer", environment["VISOR_SERVER"] ?? "http://127.0.0.1:3142", "-VisorOpen", "visor://terminals",
    ]
    app.launch()
    sleep(3)

    let new = app.buttons["New"].firstMatch

    guard new.waitForExistence(timeout: 5) else { throw XCTSkip("Visor has no agent CLIs to start.") }

    new.tap()
    sleep(1)
    shot("agents-new-menu")

    app.terminate()
    app.launchArguments = [
      "-VisorServer", environment["VISOR_SERVER"] ?? "http://127.0.0.1:3142", "-VisorOpen", "visor://terminal/home",
    ]
    app.launch()

    let snippets = app.buttons["Snippets"].firstMatch

    XCTAssertTrue(snippets.waitForExistence(timeout: 10))
    sleep(2)
    snippets.tap()
    app.buttons["Agents"].firstMatch.tap()

    let first = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'New '")).firstMatch

    XCTAssertTrue(first.waitForExistence(timeout: 5))
    sleep(1)
    shot("agents-tiles")
    first.tap()
    XCTAssertTrue(app.buttons["Home"].waitForExistence(timeout: 5))
    shot("agents-place")
    app.buttons["Home"].firstMatch.tap()
    sleep(6)
    shot("agents-started")
    app.buttons["Terminal"].firstMatch.tap()
    app.buttons["End shell"].firstMatch.tap()
    XCTAssertTrue(app.staticTexts["The shell ended"].waitForExistence(timeout: 10))
  }

  func testChanges() {
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-428"]
    app.launch()

    let changes = app.buttons["Changes"].firstMatch

    XCTAssertTrue(changes.waitForExistence(timeout: 15))
    changes.tap()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The diff never said it's hosted")
    shot("changes-diff")

    app.buttons["More"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Against main"].waitForExistence(timeout: 5))
    app.buttons["Against main"].tap()
    sleep(3)
    shot("changes-branch")

    app.buttons["Comments"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Comments"].waitForExistence(timeout: 5))
    shot("changes-comments")
  }

  /// The tab bar, Sentinel beside it, the slide-out with the places that aren't tabs, links that
  /// pick a tab, and Settings, Navigation swapping a place into the tab bar and back.
  func testNavigation() {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    XCTAssertFalse(app.buttons["composer-field"].exists)

    let sentinel = app.buttons["sentinel-button"]

    // One element for Sentinel's slot: the button, not the tab under it.
    XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == 'Sentinel'")).count, 0)
    XCTAssertEqual(sentinel.label, "Ask Visor")
    shot("nav-home")

    for tab in ["Chats", "Work", "Terminal"] {
      app.tabBars.buttons[tab].tap()
      let picked = expectation(for: NSPredicate(format: "isSelected == true"), evaluatedWith: app.tabBars.buttons[tab])

      wait(for: [picked], timeout: 5)
      XCTAssertTrue(sentinel.isHittable)
    }

    // A tap on Sentinel's button opens the new chat composer over the tab shown, and a swipe down puts it away.
    sentinel.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["Send"].exists)
    XCTAssertTrue(app.tabBars.buttons["Terminal"].isSelected)
    shot("nav-terminal-composer")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
      .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6)))
    XCTAssertTrue(app.buttons["Send"].waitForNonExistence(timeout: 5))

    app.tabBars.buttons["Home"].tap()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))

    // Holding it opens Sentinel and leaves Home's tab picked.
    sentinel.press(forDuration: 1.5)
    XCTAssertTrue(app.buttons["Close"].waitForExistence(timeout: 5))
    shot("nav-sentinel")
    app.buttons["Close"].tap()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.tabBars.buttons["Home"].isSelected)

    // The … menu holds Customize Home and the usage.
    app.buttons["home-more"].firstMatch.tap()
    XCTAssertTrue(app.buttons["Customize Home"].waitForExistence(timeout: 5))
    shot("nav-home-more")
    app.buttons["Customize Home"].tap()
    XCTAssertTrue(app.navigationBars["Customize Home"].waitForExistence(timeout: 5))
    app.navigationBars.buttons.firstMatch.tap()

    app.buttons["Sidebar"].firstMatch.tap()
    sleep(1)
    shot("nav-slide-out")
    app.buttons["place-todos"].tap()
    XCTAssertTrue(app.navigationBars["Todos"].waitForExistence(timeout: 5))

    // Each tab keeps its own stack.
    app.tabBars.buttons["Chats"].tap()
    XCTAssertTrue(app.navigationBars["Chats"].waitForExistence(timeout: 5))
    app.tabBars.buttons["Home"].tap()
    XCTAssertTrue(app.navigationBars["Todos"].waitForExistence(timeout: 5))
    app.navigationBars.buttons.firstMatch.tap()

    // Chats' New chat opens the composer over Chats, and a tap outside it puts it away.
    app.tabBars.buttons["Chats"].tap()
    app.buttons["New chat"].firstMatch.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    XCTAssertTrue(app.tabBars.buttons["Chats"].isSelected)
    shot("nav-new-chat")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap()
    XCTAssertTrue(app.buttons["Send"].waitForNonExistence(timeout: 5))

    // Go to's New chat opens it too.
    app.buttons["palette"].firstMatch.tap()

    // In the palette's list, not Chats' own New chat under it.
    let newChat = app.collectionViews.buttons
      .matching(NSPredicate(format: "label BEGINSWITH 'New chat' AND NOT (label CONTAINS ' in ')")).firstMatch

    XCTAssertTrue(newChat.waitForExistence(timeout: 5))
    newChat.tap()
    XCTAssertTrue(app.buttons["Send"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    shot("nav-palette-new-chat")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap()
    XCTAssertTrue(app.buttons["Send"].waitForNonExistence(timeout: 5))

    // A swipe from the edge of a tab's first screen pulls the slide-out too.
    app.tabBars.buttons["Chats"].tap()
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
      .press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5)))
    XCTAssertTrue(app.buttons["place-todos"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["place-todos"].isHittable)
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    sleep(1)
    app.tabBars.buttons["Home"].tap()

    app.buttons["Sidebar"].firstMatch.tap()
    sleep(1)
    app.buttons.matching(NSPredicate(format: "label CONTAINS 'Settings'")).firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))

    let navigation = app.staticTexts["Navigation"].firstMatch

    for _ in 0..<3 where !(navigation.exists && navigation.isHittable) { app.swipeUp() }

    navigation.tap()
    XCTAssertTrue(app.navigationBars["Navigation"].waitForExistence(timeout: 5))
    shot("nav-settings")

    // GitHub takes the last tab's place, then everything goes back for the other tours.
    app.buttons["Add GitHub to the tab bar"].firstMatch.tap()
    XCTAssertTrue(app.tabBars.buttons["GitHub"].waitForExistence(timeout: 5))
    XCTAssertFalse(app.tabBars.buttons["Terminal"].exists)
    shot("nav-settings-swapped")
    app.tabBars.buttons["GitHub"].tap()
    XCTAssertTrue(app.navigationBars["GitHub"].waitForExistence(timeout: 5))
    shot("nav-github-tab")
    app.tabBars.buttons["Home"].tap()

    let reset = app.buttons["Put the navigation back"].firstMatch

    for _ in 0..<3 where !(reset.exists && reset.isHittable) { app.swipeUp() }

    reset.tap()
    XCTAssertTrue(app.tabBars.buttons["Terminal"].waitForExistence(timeout: 5))
  }

  /// The running bar above Home's tab bar: one run opens its conversation, several open the list of
  /// them all. It shows only while the demo has something running.
  func testRunningBar() throws {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let bar = app.otherElements["running-accessory"]

    // Two chats of the demo's own, which run while its scripted model answers.
    if !bar.waitForExistence(timeout: 5) {
      for ask in ["Draft this week's changelog", "Look over the chamber board"] {
        app.buttons["sentinel-button"].tap()
        _ = app.keyboards.firstMatch.waitForExistence(timeout: 5)
        app.typeText(ask)
        app.buttons["Send"].firstMatch.tap()
        _ = app.navigationBars.buttons.firstMatch.waitForExistence(timeout: 10)
        app.navigationBars.buttons.firstMatch.tap()
        _ = app.staticTexts["Needs you"].waitForExistence(timeout: 5)
      }
    }

    try XCTSkipUnless(bar.waitForExistence(timeout: 5), "Nothing is running in the demo.")
    shot("running-bar")
    bar.tap()

    if app.navigationBars.matching(NSPredicate(format: "identifier ENDSWITH ' running'")).firstMatch
      .waitForExistence(timeout: 3)
    {
      shot("running-sheet")
      app.buttons.matching(NSPredicate(format: "label == 'Stop'")).firstMatch.waitForExistence(timeout: 3)
      app.cells.firstMatch.tap()
    }

    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 10))
    shot("running-opened")
  }

  /// A link to a tab's place picks that tab; any other opens on the tab shown.
  func testLinksPickTabs() {
    visit("visor://chats", "nav-link-chats")
    XCTAssertTrue(app.tabBars.buttons["Chats"].isSelected)
    visit("visor://github", "nav-link-github")
    XCTAssertTrue(app.tabBars.buttons["Home"].isSelected)
    visit("visor://search", "nav-go-to")
    XCTAssertTrue(app.searchFields.firstMatch.waitForExistence(timeout: 5))
  }

  func testLinkedSwitch() {
    app.launchArguments += ["-VisorFakeLinked", "YES"]
    app.launch()
    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForExistence(timeout: 15))
    app.buttons["Sidebar"].firstMatch.tap()
    XCTAssertTrue(app.buttons["visor-switcher"].waitForExistence(timeout: 10))
    app.buttons["visor-switcher"].tap()

    let linked = app.buttons.matching(identifier: "linked-instance").firstMatch

    XCTAssertTrue(linked.waitForExistence(timeout: 10))
    shot("linked-switcher")
    linked.tap()
    sleep(4)
    shot("linked-home")

    let row = app.buttons.matching(identifier: "need-row").firstMatch

    XCTAssertTrue(row.waitForExistence(timeout: 10))
    row.tap()
    sleep(3)
    shot("linked-opened")
    XCTAssertTrue(
      app.buttons["composer-field"].waitForExistence(timeout: 10) || app.navigationBars["Calendar"].exists
        || app.navigationBars["Todos"].exists)
    app.navigationBars.buttons.firstMatch.tap()
    sleep(2)

    // A conversation's row opens it on the instance shown, found in the whole list: by afternoon the
    // demo's meetings fill Home's card.
    let all = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'All '")).firstMatch

    XCTAssertTrue(all.waitForExistence(timeout: 10))
    all.tap()

    let chat = app.buttons.matching(identifier: "need-row").matching(NSPredicate(format: "label CONTAINS 'TEST-'"))
      .firstMatch

    XCTAssertTrue(chat.waitForExistence(timeout: 10))
    chat.tap()
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 15))
    sleep(2)
    shot("linked-conversation")
  }

  /// A widget's or the Live Activity's link opens on this phone's own Visor, whose rows they show,
  /// even while a linked instance is shown.
  func testOutsideLinksOpenOnYourOwnVisor() {
    app.launchArguments += ["-VisorFakeLinked", "YES"]
    launchPastIconNote()
    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForExistence(timeout: 30))
    app.buttons["Sidebar"].firstMatch.tap()
    XCTAssertTrue(app.buttons["visor-switcher"].waitForExistence(timeout: 10))
    app.buttons["visor-switcher"].tap()

    let linked = app.buttons.matching(identifier: "linked-instance").firstMatch

    XCTAssertTrue(linked.waitForExistence(timeout: 10))
    linked.tap()

    let showing = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Showing '")).firstMatch

    XCTAssertTrue(showing.waitForExistence(timeout: 10))
    guard let home = URL(string: "visor://home") else { return XCTFail("visor://home isn't a URL.") }

    XCUIDevice.shared.system.open(home)

    let open = springboard.buttons["Open"].firstMatch

    if open.waitForExistence(timeout: 3) { open.tap() }

    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForExistence(timeout: 10))
    sleep(2)
    XCTAssertFalse(showing.exists)
  }

  func testWeatherCards() {
    app.launchArguments += ["-VisorFakeForecast", "YES"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let customize = app.buttons["Customize Home"].firstMatch

    for _ in 0..<4 where !customize.isHittable { app.swipeUp() }

    customize.tap()
    XCTAssertTrue(app.navigationBars["Customize Home"].waitForExistence(timeout: 5))

    // Three weather cards: the weather now, the hours and the days.
    for shows in ["Now", "Hours", "Days"] {
      let add = app.buttons["add-weather"].firstMatch

      for _ in 0..<3 where !add.isHittable { app.swipeUp() }

      add.tap()
      sleep(1)

      guard shows != "Now" else { continue }

      app.swipeDown()
      app.swipeDown()

      let menus = app.buttons.matching(identifier: "weather-shows")
      let menu = menus.element(boundBy: menus.count - 1)

      if menu.waitForExistence(timeout: 3) {
        menu.tap()
        app.buttons[shows].firstMatch.tap()
        sleep(1)
      }
    }

    app.navigationBars.buttons.firstMatch.tap()
    sleep(3)

    for index in 1...3 {
      app.swipeUp()
      sleep(1)
      shot("weather-\(index)")
    }

    for _ in 0..<4 where !customize.isHittable { app.swipeUp() }

    customize.tap()

    let reset = app.buttons["Put back the default cards"].firstMatch

    for _ in 0..<5 where !reset.isHittable { app.swipeUp() }

    reset.tap()
  }

  func testEditorProbe() {
    let folder = ProcessInfo.processInfo.environment["VISOR_PROBE_FOLDER"] ?? ""

    var link = URLComponents(string: "visor://editor")!

    link.queryItems = [.init(name: "folder", value: folder), .init(name: "file", value: "src/banner.ts")]
    app.launchArguments += ["-VisorOpen", link.url!.absoluteString]
    app.launch()
    let ready = app.staticTexts["editor-ready"].waitForExistence(timeout: 20)

    sleep(3)
    print("EDITOR LOG: \(app.staticTexts["editor-log"].firstMatch.label)")
    XCTAssertTrue(ready, "The page never said it's hosted")
    sleep(2)
    shot("editor-probe")

    // Selecting a word brings up the page's own actions over the code.
    let code = app.webViews.firstMatch

    if code.waitForExistence(timeout: 5) {
      // Line 3's "banner".
      code.coordinate(withNormalizedOffset: CGVector(dx: 0.46, dy: 0.143)).doubleTap()
      sleep(2)
      shot("editor-selected")

      app.buttons["More"].firstMatch.tap()
      sleep(1)
      shot("editor-actions")

      let explain = app.buttons["Explain"].firstMatch

      if explain.waitForExistence(timeout: 3) {
        explain.tap()
        sleep(3)
        shot("editor-explain")
      }
    }
  }

  /// The title lists the open files in place of the page's tab row: open a second one, switch back
  /// through the menu, and close the other.
  func testEditorTabs() throws {
    guard let folder = ProcessInfo.processInfo.environment["VISOR_PROBE_FOLDER"] else {
      throw XCTSkip("VISOR_PROBE_FOLDER names no demo folder to open files in.")
    }
    var link = URLComponents(string: "visor://editor")!

    link.queryItems = [.init(name: "folder", value: folder), .init(name: "file", value: "src/banner.ts")]
    app.launchArguments += ["-VisorOpen", link.url!.absoluteString]
    app.launch()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The page never said it's hosted")

    // The system's title menu, labelled with the open file's name.
    let title = app.navigationBars.firstMatch.buttons.matching(NSPredicate(format: "label ENDSWITH '.ts'")).firstMatch
    let showing = { (name: String) -> Bool in
      let found = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label ENDSWITH %@", name), object: title)

      return XCTWaiter().wait(for: [found], timeout: 15) == .completed
    }

    XCTAssertTrue(title.waitForExistence(timeout: 15), "The title isn't a menu of open files")
    XCTAssertTrue(showing("banner.ts"))
    sleep(2)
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
    sleep(1)

    title.tap()
    sleep(1)
    shot("editor-tabs-menu")
    app.buttons["banner.ts"].firstMatch.tap()
    XCTAssertTrue(showing("banner.ts"), "The menu didn't switch files: \(title.label)")

    title.tap()
    app.buttons["Close others"].firstMatch.tap()
    sleep(1)
    title.tap()
    sleep(1)
    XCTAssertFalse(app.buttons["greeting.ts"].exists, "Close others left greeting.ts open")
    XCTAssertFalse(app.buttons["Close others"].exists)
    shot("editor-tabs-closed")
  }

  /// Comments in the editor are the app's own: select lines, comment, see the marker, open the
  /// thread from the list, answer the agent's reply, and see the agent resolve it. Writes to the demo,
  /// so it runs against `TEST_RUNNER_VISOR_SERVER`'s own.
  func testEditorComments() throws {
    // A comment needs a real folder of the demo's, like a ticket's worktree from /api/code/folders.
    guard let folder = ProcessInfo.processInfo.environment["VISOR_PROBE_FOLDER"] else {
      throw XCTSkip("VISOR_PROBE_FOLDER names no demo folder to comment in.")
    }
    var link = URLComponents(string: "visor://editor")!

    link.queryItems = [.init(name: "folder", value: folder), .init(name: "file", value: "src/banner.ts")]
    app.launchArguments += ["-VisorOpen", link.url!.absoluteString]
    app.launch()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60), "The page never said it's hosted")
    sleep(2)
    shot("comments-editor")

    let threads = app.staticTexts["editor-threads"]
    let waitFor = { (text: String, timeout: TimeInterval) -> Bool in
      let found = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS %@", text), object: threads)

      return XCTWaiter().wait(for: [found], timeout: timeout) == .completed
    }

    sleep(3)

    // A finger down the line numbers opens the composer on those lines, as the web's drag opens its box.
    // The page hides its gutter from accessibility, so the numbers are found where they're drawn.
    func number(_ line: Int) -> XCUICoordinate {
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.057, dy: 0.202 + Double(line - 1) * 0.0264))
    }

    number(1).press(forDuration: 0.05, thenDragTo: number(3), withVelocity: .slow, thenHoldForDuration: 0.3)

    let dragged = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'src/banner.ts:1-3'")).firstMatch

    XCTAssertTrue(dragged.waitForExistence(timeout: 10), "Dragging the numbers opened no composer")
    shot("comments-gutter-drag")
    app.buttons["Cancel"].firstMatch.tap()
    XCTAssertTrue(dragged.waitForNonExistence(timeout: 5))

    // Line 3's "banner".
    app.webViews.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.46, dy: 0.143)).doubleTap()
    sleep(1)
    app.buttons["More"].firstMatch.tap()
    app.buttons["Comment"].firstMatch.tap()

    let note = app.textViews["comment-note"].exists ? app.textViews["comment-note"] : app.textFields["comment-note"]

    XCTAssertTrue(note.waitForExistence(timeout: 10), "The composer didn't open")

    let place = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'src/banner.ts:'")).firstMatch.label
    let line = Int(place.split(separator: ":").last ?? "") ?? 1
    note.typeText("Why is the banner here?")
    sleep(1)

    // The keyboard's first-run tip covers the sheet.
    if app.buttons["Continue"].exists { app.buttons["Continue"].tap() }

    shot("comments-composer")
    app.buttons["Send"].firstMatch.tap()

    // The demo's agent answers a question in its thread.
    XCTAssertTrue(waitFor("2-open", 60), "No marker or answer: \(threads.label)")
    sleep(2)
    shot("comments-markers")

    // The marker beside the line, just past its number.
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.099, dy: 0.202 + Double(line - 1) * 0.0264)).tap()
    sleep(1)
    shot("comments-thread-marker")

    if app.buttons["Done"].exists { app.buttons["Done"].firstMatch.tap() }

    app.buttons["Comments"].firstMatch.tap()
    sleep(1)
    shot("comments-list")
    app.buttons["Open"].firstMatch.tap()
    sleep(1)
    shot("comments-thread")

    let reply = app.textViews["comment-reply"].exists ? app.textViews["comment-reply"] : app.textFields["comment-reply"]

    XCTAssertTrue(reply.waitForExistence(timeout: 5), "The thread takes no reply")
    reply.tap()
    // The demo's agent leaves a comment of its own when asked to.
    reply.typeText("Thanks. Leave a comment on src/banner.ts:3 as well")
    app.buttons["Send reply"].firstMatch.tap()
    XCTAssertTrue(waitFor("1-open", 60), "The agent left no comment: \(threads.label)")
    sleep(1)
    shot("comments-replied")

    // Back to the list, to resolve the agent's.
    app.navigationBars.matching(NSPredicate(format: "identifier BEGINSWITH 'src/banner.ts'")).buttons.firstMatch.tap()
    sleep(1)
    app.buttons.matching(NSPredicate(format: "label == 'Open'")).element(boundBy: 1).tap()
    sleep(1)
    shot("comments-agent-thread")
    app.buttons["More"].firstMatch.tap()
    app.buttons["Resolve"].firstMatch.tap()
    XCTAssertTrue(waitFor("-resolved", 30), "Not resolved: \(threads.label)")
    sleep(2)
    shot("comments-resolved")

    // The page forgets with its screen; the app brings the comment back.
    app.terminate()
    app.launch()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 30))
    XCTAssertTrue(waitFor("3-open", 30), "The owner's comment didn't come back: \(threads.label)")
    shot("comments-reopened")
  }

  func testConversationMenu() {
    app.launchArguments += ["-VisorOpen", "visor://chats"]
    app.launch()
    XCTAssertTrue(app.navigationBars["Chats"].waitForExistence(timeout: 15))

    let row = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-429'")).firstMatch

    XCTAssertTrue(row.waitForExistence(timeout: 10))
    sleep(2)
    row.press(forDuration: 1.5)
    sleep(1)
    shot("menu-conversation")

    // A run that stopped halfway may have left it pinned.
    if app.buttons["Unpin"].firstMatch.exists {
      app.buttons["Unpin"].firstMatch.tap()
      sleep(2)
      row.press(forDuration: 1.5)
      sleep(1)
    }

    let pin = app.buttons["Pin"].firstMatch

    if pin.waitForExistence(timeout: 3) {
      pin.tap()
      sleep(2)
      app.tabBars.buttons["Home"].tap()
      sleep(1)
      app.buttons["Sidebar"].firstMatch.tap()
      sleep(1)
      shot("menu-pinned")

      // Unpin it again for the other tours.
      let pinned = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-429'")).firstMatch

      if pinned.waitForExistence(timeout: 3) {
        pinned.press(forDuration: 1.2)
        app.buttons["Unpin"].firstMatch.tap()
      }
    }
  }

  func testServers() {
    app.launch()
    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForExistence(timeout: 15))
    app.buttons["Sidebar"].firstMatch.tap()

    let servers = app.buttons["place-servers"]

    sleep(1)
    // The slide-out draws its rows as they scroll in.
    for _ in 0..<3 where !(servers.exists && servers.isHittable) { app.collectionViews.firstMatch.swipeUp() }

    servers.tap()
    XCTAssertTrue(app.navigationBars["Servers"].waitForExistence(timeout: 5))
    sleep(3)
    shot("servers-list")

    let system = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'atlas'")).firstMatch

    if system.waitForExistence(timeout: 5) {
      system.tap()
      sleep(4)
      shot("servers-detail")
      app.buttons["24h"].firstMatch.tap()
      sleep(3)
      shot("servers-detail-day")
    }
  }

  func testTodos() {
    visit("visor://todos", "todos-list", wait: 8)

    let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Review the release notes'")).firstMatch

    if row.waitForExistence(timeout: 5) {
      row.tap()
      sleep(1)
      shot("todos-editor")
      app.buttons["Close"].firstMatch.tap()
      sleep(1)
    }

    let field = app.textFields["Add a todo"].firstMatch

    XCTAssertTrue(field.waitForExistence(timeout: 5))
    field.tap()
    app.typeText("Water the turret plants\n")
    sleep(2)
    shot("todos-added")

    let done = app.buttons["Done"].firstMatch

    if done.waitForExistence(timeout: 3) {
      done.tap()
      sleep(2)
      shot("todos-completed")
    }
  }

  func testCalendar() {
    visit("visor://calendar", "calendar-agenda", wait: 8)

    let event = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Chamber review'")).firstMatch

    if event.waitForExistence(timeout: 5) {
      event.tap()
      sleep(1)
      shot("calendar-event")
      app.buttons["Close"].firstMatch.tap()
      sleep(1)
    }

    let add = app.buttons["New event"].firstMatch

    XCTAssertTrue(add.waitForExistence(timeout: 5))
    add.tap()
    sleep(1)
    app.textFields["Title"].firstMatch.tap()
    app.typeText("Turret calibration")
    shot("calendar-new")
    app.buttons["Save"].firstMatch.tap()
    sleep(3)
    shot("calendar-saved")
  }

  func testCode() {
    visit("visor://code", "code-folders", wait: 8)

    let folder = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-431'")).firstMatch

    XCTAssertTrue(folder.waitForExistence(timeout: 5))
    folder.tap()
    sleep(2)
    shot("code-files")

    let changed = app.buttons.matching(NSPredicate(format: "label CONTAINS 'index.html'")).firstMatch

    XCTAssertTrue(changed.waitForExistence(timeout: 5))
    changed.tap()
    XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 20))
    sleep(2)
    shot("code-editor")

    // The app's own view of the file, its diff and its editing.
    app.buttons["More"].firstMatch.tap()
    app.buttons["Plain view"].firstMatch.tap()
    sleep(2)
    shot("code-file")

    app.buttons["Edit"].firstMatch.tap()
    sleep(1)
    app.typeText("<!-- edited on the phone -->\n")
    shot("code-editing")
    app.buttons["Save"].firstMatch.tap()
    sleep(3)
    shot("code-saved")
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
    visit("visor://code", "file-tree-folders", wait: 8)

    let folder = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-431'")).firstMatch

    XCTAssertTrue(folder.waitForExistence(timeout: 5))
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
    sleep(2)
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

  // The board, a card's Move to, its filters, an issue and its status and assignee pickers. Dragging
  // cards between columns writes, so only against a demo of this test's own.
  func testJira() {
    visit("visor://home", "jira-home", wait: 6)
    app.buttons["Sidebar"].firstMatch.tap()
    sleep(1)
    shot("jira-sidebar")

    let place = app.buttons["place-jira"]

    XCTAssertTrue(place.waitForExistence(timeout: 5))
    place.tap()
    XCTAssertTrue(app.navigationBars["Jira"].waitForExistence(timeout: 10))
    sleep(3)
    shot("jira-board")
    XCTAssertTrue(column("To Do").exists)
    XCTAssertTrue(column("Ready to Release").exists)

    let welcome = card("TEST-421")

    XCTAssertTrue(welcome.waitForExistence(timeout: 5))
    welcome.press(forDuration: 1)

    let moveTo = app.buttons["Move to…"].firstMatch

    XCTAssertTrue(moveTo.waitForExistence(timeout: 5))
    shot("jira-card-menu")
    moveTo.tap()
    XCTAssertTrue(app.navigationBars["Move TEST-421"].waitForExistence(timeout: 5))
    sleep(1)
    shot("jira-card-move")
    app.buttons["Close"].firstMatch.tap()
    sleep(1)

    if !server.hasSuffix(":3142") { dragBetweenColumns() }

    app.buttons["jira-filters"].firstMatch.tap()
    sleep(1)
    shot("jira-filters")
    app.buttons["Assigned to me"].firstMatch.tap()
    sleep(1)
    shot("jira-mine")

    let issue = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Companion cube'")).firstMatch

    XCTAssertTrue(issue.waitForExistence(timeout: 5))

    // It's in the second column, so the board swipes along to it.
    for _ in 0..<3 where !issue.isHittable { app.scrollViews.firstMatch.swipeLeft() }

    issue.tap()
    XCTAssertTrue(app.buttons["jira-status"].waitForExistence(timeout: 10))
    sleep(1)
    shot("jira-issue")

    app.buttons["jira-status"].tap()
    sleep(2)
    shot("jira-move")
    app.buttons["Close"].firstMatch.tap()
    sleep(1)

    app.buttons["jira-assignee"].firstMatch.tap()
    sleep(2)
    shot("jira-assignee")
    app.buttons["Close"].firstMatch.tap()
    sleep(1)

    app.swipeUp()
    sleep(1)
    shot("jira-comments")
  }

  private func column(_ name: String) -> XCUIElement { app.descendants(matching: .any)["jira-column-\(name)"] }

  private func card(_ key: String) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", key)).firstMatch
  }

  // A card dragged onto the next column, which peeks at the board's edge, moves there. One dragged to
  // a column off screen goes by the strip of columns a lift shows, and QA's two statuses ask which.
  private func dragBetweenColumns() {
    let cake = card("TEST-426")

    XCTAssertTrue(cake.waitForExistence(timeout: 5))
    // Dropped at once: held at the edge, the board scrolls on under the card.
    cake.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      .press(
        forDuration: 1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.45)),
        withVelocity: .slow, thenHoldForDuration: 0.1)
    sleep(3)
    shot("jira-dropped")
    XCTAssertGreaterThan(cake.frame.minX, app.frame.midX)

    // The strip lays its five columns out three to a row just above the tab bar, so QA starts the second
    // and lowest row.
    let foot = app.tabBars.firstMatch.frame.minY
    let cell = (app.frame.width - 32 - 20 - 16) / 3
    let qa = CGVector(dx: (26 + cell / 2) / app.frame.width, dy: (foot - 44) / app.frame.height)

    card("TEST-421").coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
      .press(
        forDuration: 1, thenDragTo: app.coordinate(withNormalizedOffset: qa), withVelocity: .slow,
        thenHoldForDuration: 2)

    let passed = app.buttons["QA Passed"].firstMatch

    XCTAssertTrue(passed.waitForExistence(timeout: 5))
    shot("jira-drop-choose")
    passed.tap()
    sleep(3)
    shot("jira-dropped-off-screen")
    XCTAssertTrue(column("QA").label.hasSuffix("3 issues"))
  }

  // Start, which writes, so only against a demo of this test's own.
  func testJiraStart() throws {
    try XCTSkipIf(server.hasSuffix(":3142"), "Writes go only to a demo of this test's own.")

    visit("visor://jira/TEST-415", "jira-write-start", wait: 8)

    let start = app.buttons["jira-start"].firstMatch

    XCTAssertTrue(start.waitForExistence(timeout: 5))
    start.tap()
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 15))
    sleep(2)
    shot("jira-write-started")
  }

  // A move and a comment, which write, so only against a demo of this test's own.
  func testJiraMoveAndComment() throws {
    try XCTSkipIf(server.hasSuffix(":3142"), "Writes go only to a demo of this test's own.")

    visit("visor://jira/TEST-417", "jira-write-issue", wait: 8)
    app.buttons["jira-status"].tap()

    let passed = app.buttons.matching(NSPredicate(format: "label CONTAINS 'QA Passed'")).firstMatch

    XCTAssertTrue(passed.waitForExistence(timeout: 5))
    passed.tap()
    sleep(3)
    XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS 'Status: QA Passed'")).firstMatch.exists)
    shot("jira-write-moved")

    app.swipeUp()

    let field = app.textFields["Comment, in Markdown"].firstMatch

    XCTAssertTrue(field.waitForExistence(timeout: 5))
    field.tap()
    app.typeText("Checked on the phone.")
    app.buttons["Send"].firstMatch.tap()
    // The demo takes a comment without keeping it, so a send that worked leaves no error behind.
    XCTAssertFalse(app.alerts["Something went wrong"].waitForExistence(timeout: 4))
    shot("jira-write-commented")
  }

  // The changelog chat asks how to group it, and the answer brings a draft with suggested replies,
  // once picked and once in the owner's own words. It starts chats, so only against a demo of this
  // test's own.
  func testQuestionAndReplies() throws {
    try XCTSkipIf(server.hasSuffix(":3142"), "Writes go only to a demo of this test's own.")

    let option = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'By area'")).firstMatch

    askForAChangelog()
    XCTAssertTrue(option.waitForExistence(timeout: 20))
    sleep(1)
    shot("question-open")
    option.tap()

    let reply = app.buttons["Make it shorter"].firstMatch

    XCTAssertTrue(reply.waitForExistence(timeout: 20))
    XCTAssertFalse(option.exists)
    sleep(1)
    shot("question-replies")
    reply.tap()
    XCTAssertTrue(reply.waitForNonExistence(timeout: 10))

    app.terminate()
    askForAChangelog()

    let own = app.textFields["Your own answer"].firstMatch

    XCTAssertTrue(own.waitForExistence(timeout: 20))
    own.tap()
    app.typeText("Group it by team")
    sleep(1)
    shot("question-own-answer")
    app.buttons["Send answer"].firstMatch.tap()
    XCTAssertTrue(app.staticTexts["Group it by team"].waitForExistence(timeout: 10))
    XCTAssertTrue(app.buttons["Make it shorter"].waitForExistence(timeout: 20))
  }

  private func askForAChangelog() {
    app.launchArguments = ["-VisorServer", server, "-VisorOpen", "visor://home"]
    app.launch()

    let sentinel = app.buttons["sentinel-button"]

    XCTAssertTrue(sentinel.waitForExistence(timeout: 15))
    sentinel.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    app.typeText("Draft this week's changelog")
    app.buttons["Send"].firstMatch.tap()
  }

  // A transcript a little taller than the screen drew nothing when it opened, though its rows had
  // frames. The demo's TEST-428 is that long after two more exchanges, so it opens again after each of
  // three and looks at the pixels. It sends, so only against a fresh demo of this test's own.
  func testLongTranscriptDraws() throws {
    try XCTSkipIf(server.hasSuffix(":3142"), "Writes go only to a demo of this test's own.")

    let questions = ["Can you summarise where this stands?", "And what is left after that?", "When can it ship?"]

    for (index, question) in questions.enumerated() {
      visit("visor://chat/TEST-428", "long-transcript-\(index)", wait: 1)

      let compose = app.buttons["composer-field"].firstMatch

      XCTAssertTrue(compose.waitForExistence(timeout: 15))
      compose.tap()
      app.typeText(question)
      app.buttons["Send"].firstMatch.tap()

      let reply = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Noted: \"\(question)"))

      XCTAssertTrue(reply.firstMatch.waitForExistence(timeout: 20))
      visit("visor://chat/TEST-428", "long-transcript-\(index)-opened", wait: 6)

      // Asking the app for an element redraws the rows, so the pixels are taken before anything is asked.
      let screen = XCUIScreen.main.screenshot().image

      XCTAssertTrue(reply.firstMatch.waitForExistence(timeout: 5))

      let top = app.navigationBars.firstMatch.frame.maxY

      XCTAssertTrue(drawsSomething(screen, in: CGRect(x: 0, y: top + 8, width: app.frame.width, height: 300)))
    }
  }

  // Whether anything stands out from the screen's background in `area`, which an empty screen's
  // accessibility tree can't say.
  private func drawsSomething(_ screen: UIImage, in area: CGRect) -> Bool {
    let scale = screen.scale

    guard
      let cropped = screen.cgImage?.cropping(
        to: CGRect(x: area.minX * scale, y: area.minY * scale, width: area.width * scale, height: area.height * scale)),
      let context = CGContext(
        data: nil, width: 100, height: 100, bitsPerComponent: 8, bytesPerRow: 400,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
      let pixels = context.data?.assumingMemoryBound(to: UInt8.self)
    else { return false }

    context.draw(cropped, in: CGRect(x: 0, y: 0, width: 100, height: 100))

    let background = (0..<3).map { Int(pixels[$0]) }
    let marked = (0..<10_000).count(where: { pixel in
      (0..<3).contains { abs(Int(pixels[pixel * 4 + $0]) - background[$0]) > 24 }
    })

    return marked > 100
  }

  func testGithub() {
    visit("visor://github", "github-pulls", wait: 8)
    XCTAssertTrue(app.navigationBars["GitHub"].waitForExistence(timeout: 5))
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Reviews'")).firstMatch.tap()
    sleep(1)
    shot("github-reviews")
    app.buttons["Actions"].firstMatch.tap()
    sleep(3)
    shot("github-actions")

    visit("visor://github/aperture/test-chambers/pull/121", "github-pull", wait: 8)
    app.swipeUp()
    sleep(1)
    shot("github-pull-checks")

    let files = app.buttons["pull-files"].firstMatch

    if !files.isHittable { app.swipeDown() }

    XCTAssertTrue(files.waitForExistence(timeout: 5))
    files.tap()
    sleep(3)
    shot("github-files")

    visit("visor://github/aperture/test-chambers/runs/9001", "github-run", wait: 8)

    let log = app.buttons["Show the log"].firstMatch

    XCTAssertTrue(log.waitForExistence(timeout: 5))
    log.tap()
    sleep(3)
    shot("github-log")
    app.buttons["Close"].firstMatch.tap()
    sleep(1)

    app.buttons["rerun"].firstMatch.tap()
    sleep(1)
    shot("github-rerun-menu")
    app.buttons["Re-run failed jobs"].firstMatch.tap()
    sleep(1)
    shot("github-rerun-confirm")

    // The question shows as a popover without Cancel on a phone; a tap beside it puts it away.
    if app.buttons["Cancel"].exists {
      app.buttons["Cancel"].tap()
    } else {
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.97)).tap()
    }

    XCTAssertTrue(app.buttons["rerun"].waitForExistence(timeout: 5))
  }

  func testWork() {
    visit("visor://work", "work-open", wait: 8)
    app.buttons["Needs you"].firstMatch.tap()
    sleep(1)
    shot("work-needs")
  }

  func testSettingsPages() {
    for row in ["Persona", "Heartbeat", "Crons", "Connectors"] {
      visit("visor://settings", "settings-root", wait: 6)

      let cell = app.staticTexts[row].firstMatch

      for _ in 0..<3 where !(cell.exists && cell.isHittable) { app.swipeUp() }

      guard cell.waitForExistence(timeout: 4) else { continue }

      cell.tap()
      sleep(2)
      shot("settings-\(row.lowercased().replacingOccurrences(of: " ", with: "-"))")
    }
  }

  func testTitles() {
    visit("visor://needs", "titles-needs")
    visit("visor://chats", "titles-chats")
    visit("visor://settings", "titles-settings")
  }

  private func loading(_ prefix: String) -> XCUIElement {
    app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch
  }

  /// Each screen's ghost while its first load is held back, and Sentinel while the app connects.
  func testLoadingGhosts() {
    app.launchArguments += ["-VisorHold", "600", "-VisorHoldLaunch", "YES"]
    app.launch()
    XCTAssertTrue(loading("Connecting to").waitForExistence(timeout: 15))
    shot("loading-launch")

    for screen in ["home", "chats", "needs", "todos", "calendar", "work", "servers", "terminals", "chat/TEST-428"] {
      app.terminate()
      app.launchArguments = ["-VisorServer", server, "-VisorHold", "600", "-VisorOpen", "visor://\(screen)"]
      app.launch()

      XCTAssertTrue(loading("Loading").waitForExistence(timeout: 15), "\(screen) shows no ghost")
      sleep(1)
      shot("loading-\(screen.replacingOccurrences(of: "/", with: "-"))")
    }

    app.terminate()
    app.launchArguments = ["-VisorServer", server, "-VisorHold", "600", "-VisorOpen", "visor://settings"]
    app.launch()

    let persona = app.staticTexts["Persona"].firstMatch

    for _ in 0..<3 where !(persona.exists && persona.isHittable) { app.swipeUp() }

    if persona.waitForExistence(timeout: 5) {
      persona.tap()
      sleep(2)
      shot("loading-persona")
    }
  }

  func testEveryScreen() {
    visit("visor://needs", "every-needs")
    visit("visor://home", "every-home")
    visit("visor://sentinel", "every-sentinel")
    visit("visor://chat/TEST-428", show: "progress", "every-progress")
    visit("visor://chat/TEST-428", show: "details", "every-details")
    visit("visor://chat/TEST-431", "every-chat-431")
    visit("visor://chat/TEST-429", "every-chat-429")
    visit("visor://chat/TEST-433", "every-chat-433")

    visit("visor://chats", "every-chats")
    app.swipeUp()
    let archived = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Archived'")).firstMatch

    if archived.waitForExistence(timeout: 3) {
      archived.tap()
      sleep(2)
      shot("every-archived")
    }

    visit("visor://settings", "every-settings")

    for row in ["Chell Johnson", "Action button", "Notifications", "Voice", "Models", "Workflow", "Projects", "Memory"]
    {
      let cell = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", row)).firstMatch

      guard cell.waitForExistence(timeout: 3) else { continue }

      if !cell.isHittable { app.swipeUp() }

      cell.tap()
      sleep(1)
      shot("every-settings-\(row.lowercased().replacingOccurrences(of: " ", with: "-"))")
      app.navigationBars.buttons.firstMatch.tap()
      sleep(1)
    }
  }
  /// Shares a page from Safari into Visor through the share extension, which reads the sign-in the
  /// app left in the app group. Safari opens the page first: `xcrun simctl openurl <device> <page>`.
  func testShareFromSafari() throws {
    try XCTSkipIf(server.hasSuffix(":3142"), "Writes go only to a demo of this test's own.")
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    safari.activate()
    sleep(3)

    if !safari.buttons["Share"].firstMatch.exists {
      guard safari.buttons["Page Menu"].firstMatch.exists else { throw XCTSkip("Safari has no page open to share.") }

      safari.buttons["Page Menu"].firstMatch.tap()
    }

    let share = safari.buttons["Share"].firstMatch

    XCTAssertTrue(share.waitForExistence(timeout: 10), safari.debugDescription)
    share.tap()

    let visor = safari.staticTexts.matching(NSPredicate(format: "identifier == 'cellTitleLabel' AND label == 'Visor'"))
      .firstMatch

    XCTAssertTrue(visor.waitForExistence(timeout: 10), safari.debugDescription)
    shot("share-sheet")
    visor.tap()

    let task = safari.descendants(matching: .any)["share-task"]

    XCTAssertTrue(task.waitForExistence(timeout: 15), safari.debugDescription)
    sleep(2)
    task.tap()
    task.typeText("Summarize this page")
    shot("share-compose")
    safari.descendants(matching: .any)["share-start"].firstMatch.tap()
    XCTAssertTrue(
      safari.descendants(matching: .any)["share-started"].waitForExistence(timeout: 20), safari.debugDescription)
    shot("share-started")
  }

  /// Shares a picture from Photos into Visor. Add a large one first: `xcrun simctl addmedia <device> <photo>`.
  func testShareFromPhotos() throws {
    try XCTSkipIf(server.hasSuffix(":3142"), "Writes go only to a demo of this test's own.")
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let photos = XCUIApplication(bundleIdentifier: "com.apple.mobileslideshow")

    photos.launch()

    if photos.buttons["Continue"].waitForExistence(timeout: 3) { photos.buttons["Continue"].tap() }

    // The large photo added last, which the extension has to shrink.
    let photo = photos.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo, ' AND NOT label CONTAINS ', 20'"))
      .firstMatch

    guard photo.waitForExistence(timeout: 10) else { throw XCTSkip("Photos has no photo added this year to share.") }

    photo.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()

    let share = photos.buttons["Share"].firstMatch

    XCTAssertTrue(share.waitForExistence(timeout: 10), photos.debugDescription)
    share.tap()

    let visor = photos.staticTexts.matching(NSPredicate(format: "identifier == 'cellTitleLabel' AND label == 'Visor'"))
      .firstMatch

    XCTAssertTrue(visor.waitForExistence(timeout: 10), photos.debugDescription)
    visor.tap()

    let task = photos.descendants(matching: .any)["share-task"]

    XCTAssertTrue(task.waitForExistence(timeout: 15), photos.debugDescription)
    sleep(2)
    task.tap()
    task.typeText("What's in this picture?")
    shot("share-photo-compose")
    photos.descendants(matching: .any)["share-start"].firstMatch.tap()
    XCTAssertTrue(
      photos.descendants(matching: .any)["share-started"].waitForExistence(timeout: 30), photos.debugDescription)
    shot("share-photo-started")
  }
}
