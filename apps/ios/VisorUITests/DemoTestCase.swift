import XCTest

/// What the UI tests run against, from the test runner's environment. xcodebuild passes each one
/// with `TEST_RUNNER_` in front of its name.
enum Demo {
  private static let environment = ProcessInfo.processInfo.environment

  /// `bun run dev:demo`, or the Visor `VISOR_SERVER` names.
  static let server = environment["VISOR_SERVER"] ?? "http://127.0.0.1:3142"
  /// `VISOR_WRITABLE_DEMO=1` says the demo is the tests' own, so the tests that write may run.
  static let writable = environment["VISOR_WRITABLE_DEMO"] == "1"
  /// `VISOR_SLOW_SITES=1` says the demo answers the site list late, with `--slow-sites`.
  static let slowSites = environment["VISOR_SLOW_SITES"] == "1"
  /// The folder `shot` saves screenshots in, which also turns on the screenshot walk.
  static let shots = environment["VISOR_SHOTS"]
}

@MainActor
extension XCTestCase {
  /// Keeps a screenshot with the results, and in `VISOR_SHOTS` to compare with the design canvas.
  func shot(_ name: String) {
    let image = XCUIScreen.main.screenshot()
    let attachment = XCTAttachment(screenshot: image)

    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)

    if let folder = Demo.shots {
      try? image.pngRepresentation.write(to: URL(fileURLWithPath: folder).appending(path: "\(name).png"))
    }
  }

  func requireWritableDemo() throws {
    try XCTSkipUnless(
      Demo.writable, "It writes, so it runs only against a demo of its own, with TEST_RUNNER_VISOR_WRITABLE_DEMO=1.")
  }

  /// Whether `element` exists and `format`, like `isSelected == true` or `label ENDSWITH '3 issues'`, holds
  /// for it in time. Reading a property of an element that doesn't exist yet fails the test.
  func waitUntil(_ element: XCUIElement, _ format: String, timeout: TimeInterval = 5) -> Bool {
    let holds = XCTNSPredicateExpectation(
      predicate: NSPredicate(format: "exists == true AND (\(format))"), object: element)

    return XCTWaiter().wait(for: [holds], timeout: timeout) == .completed
  }

  /// Whether `condition` holds in time, for what a predicate on one element can't say.
  func waitUntil(timeout: TimeInterval = 5, _ condition: @escaping () -> Bool) -> Bool {
    let holds = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in condition() }, object: nil)

    return XCTWaiter().wait(for: [holds], timeout: timeout) == .completed
  }

  func hittable(_ element: XCUIElement, timeout: TimeInterval = 5) -> Bool {
    waitUntil(element, "isHittable == true", timeout: timeout)
  }
}

/// A UI test against the demo: the app signs in to `Demo.server`, and system alerts asking for a
/// permission get Allow.
@MainActor
class DemoTestCase: XCTestCase {
  var app: XCUIApplication!

  var springboard: XCUIApplication { XCUIApplication(bundleIdentifier: "com.apple.springboard") }

  override func setUp() async throws {
    continueAfterFailure = false
    app = XCUIApplication()
    app.launchArguments = ["-VisorServer", Demo.server]
    addUIInterruptionMonitor(withDescription: "Permissions") { alert in
      alert.buttons["Allow"].firstMatch.tap()

      return true
    }
  }

  /// Launches again on `link`, as a widget or a notification would open it.
  func visit(_ link: String, _ arguments: [String] = []) {
    app.terminate()
    app.launchArguments = ["-VisorServer", Demo.server, "-VisorOpen", link] + arguments
    app.launch()
  }

  /// Launches, then dismisses the system's note that the icon followed a change of theme.
  func launchPastIconNote() {
    app.launch()
    dismissIconNote()
  }

  /// The system's note that the icon followed a change of theme hides the app from a query until
  /// it's gone, and nothing but a tap on the app runs the interruption monitor.
  func dismissIconNote(timeout: TimeInterval = 3) {
    let changed = springboard.alerts.buttons["OK"].firstMatch

    if changed.waitForExistence(timeout: timeout) { changed.tap() }
  }

  /// Swipes up until `element` can be tapped, for a row a lazy list draws only once it's near.
  func reveal(_ element: XCUIElement, swipes: Int = 5) -> Bool {
    for _ in 0..<swipes where !(element.exists && element.isHittable) { app.swipeUp() }

    return hittable(element, timeout: 2)
  }

  /// The first element whose label starts with `prefix`, like a screen's "Loading" ghost.
  func labelled(_ prefix: String) -> XCUIElement {
    app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch
  }
}
