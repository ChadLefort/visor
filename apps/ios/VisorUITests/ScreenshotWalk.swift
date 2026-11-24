import XCTest

/// Not a test: walks the screens nothing else reaches and keeps a screenshot of each in
/// `VISOR_SHOTS`, to compare with the design canvas. It runs only when `VISOR_SHOTS` is set. The
/// island, the Lock Screen and StandBy have nothing to wait on, and the demo's Quick Ask moves on by
/// the clock, so those screens get fixed whiles.
final class ScreenshotWalk: DemoTestCase {
  override func setUp() async throws {
    try XCTSkipIf(Demo.shots == nil, "The screenshot walk runs only with TEST_RUNNER_VISOR_SHOTS set to a folder.")
    try await super.setUp()
  }

  private var island: XCUICoordinate { springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.025)) }

  /// Opens `link`, waits for its first load and keeps a screenshot of it.
  private func walk(_ link: String, show: String? = nil, _ name: String) {
    visit(link, show.map { ["-VisorShow", $0] } ?? [])
    XCTAssertTrue(app.wait(for: .runningForeground, timeout: 15))
    XCTAssertTrue(labelled("Loading").waitForNonExistence(timeout: 15), "\(link) never loaded")
    shot(name)
  }

  // Notification Center shows Live Activities as the Lock Screen does.
  private func lockScreenShot(_ name: String) {
    springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.005))
      .press(forDuration: 0.1, thenDragTo: springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.7)))
    sleep(2)
    shot(name)
    XCUIDevice.shared.press(.home)
    sleep(1)
  }

  // Sentinel's greeting types itself out on Home, so it's caught partway and once it's done.
  func testSentinel() {
    visit("visor://home")
    sleep(1)
    shot("sentinel-home-typing")
    sleep(2)
    shot("sentinel-home-read")
    walk("visor://sentinel", "sentinel-screen")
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

  /// The runs' Live Activity with stand-in runs: one working, a chat, several, more than it has rows
  /// for, and one waiting on the owner.
  func testRunsIsland() {
    for demo in ["working", "chat", "many", "crowd", "needs"] {
      app.launchArguments = ["-VisorServer", Demo.server, "-VisorActivityDemo", demo]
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
        "-VisorServer", Demo.server, "-VisorActivityDemo", demo, "-VisorStandByDemo", "YES", "-themeOverride", theme,
      ]
      launchPastIconNote()
      sleep(3)
      shot("standby-\(demo)-\(theme)")
      app.terminate()
    }
  }

  func testWork() {
    walk("visor://work", "work-open")

    let needs = app.buttons["Needs you"].firstMatch

    needs.tap()
    XCTAssertTrue(waitUntil(needs, "isSelected == true"))
    shot("work-needs")
  }

  func testEveryScreen() {
    walk("visor://needs", "every-needs")
    walk("visor://home", "every-home")
    walk("visor://sentinel", "every-sentinel")
    walk("visor://chat/TEST-428", show: "progress", "every-progress")
    walk("visor://chat/TEST-428", show: "details", "every-details")
    walk("visor://chat/TEST-431", "every-chat-431")
    walk("visor://chat/TEST-429", "every-chat-429")
    walk("visor://chat/TEST-433", "every-chat-433")

    walk("visor://chats", "every-chats")
    app.swipeUp()

    let archived = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Archived'")).firstMatch

    XCTAssertTrue(archived.waitForExistence(timeout: 3))
    archived.tap()
    XCTAssertTrue(app.navigationBars["Archived"].waitForExistence(timeout: 5))
    shot("every-archived")

    walk("visor://settings", "every-settings")

    for row in ["Chell Johnson", "Action button", "Notifications", "Voice", "Models", "Workflow", "Projects", "Memory"]
    {
      let cell = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", row)).firstMatch

      XCTAssertTrue(cell.waitForExistence(timeout: 3), "Settings has no \(row)")

      if !cell.isHittable { app.swipeUp() }

      cell.tap()

      let back = app.navigationBars.buttons.firstMatch

      XCTAssertTrue(back.waitForExistence(timeout: 5))
      shot("every-settings-\(row.lowercased().replacingOccurrences(of: " ", with: "-"))")
      back.tap()
      XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))
    }
  }
}
