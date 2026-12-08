import XCTest

/// What the UI tests run against, from the test runner's environment. xcodebuild passes each one
/// with `TEST_RUNNER_` in front of its name.
enum Demo {
  private static let environment = ProcessInfo.processInfo.environment

  static let server = environment["VISOR_SERVER"] ?? "http://127.0.0.1:3142"
  // oxlint-disable-next-line visor/comments
  /// The demo standing in for GLaDOS with its fixture Rex, which `bun run ios:ui` starts.
  static let linkedServer = environment["VISOR_LINKED_SERVER"]
  // oxlint-disable-next-line visor/comments
  /// The demo linked to GLaDOS whose Rex server is its own, which `bun run ios:ui` starts.
  static let rexServer = environment["VISOR_REX_SERVER"] ?? server
  static let shots = environment["VISOR_SHOTS"]
  /// `VISOR_DEMO_HEADER`, `Name: value`, is the header the bench's gate in front of a demo on the
  /// Mac's LAN address lets in.
  static let header = environment["VISOR_DEMO_HEADER"].map { ["-VisorHeader", $0] } ?? []
}

enum DemoAPI {
  struct Refused: Error, CustomStringConvertible {
    let description: String
  }

  static func get<Answer: Decodable & Sendable>(
    _ path: String, on server: String = Demo.server
  ) async throws -> Answer {
    let (data, _) = try await URLSession.shared.data(from: try url(path, on: server))

    return try JSONDecoder().decode(Answer.self, from: data)
  }

  static func post<Answer: Decodable & Sendable>(
    _ path: String, _ body: some Encodable & Sendable, on server: String = Demo.server
  ) async throws -> Answer {
    try await post(path, data: try JSONEncoder().encode(body), type: "application/json", on: server)
  }

  static func post<Answer: Decodable & Sendable>(
    _ path: String, data: Data, type: String, on server: String = Demo.server
  ) async throws -> Answer {
    var request = URLRequest(url: try url(path, on: server))

    request.httpMethod = "POST"
    request.setValue(type, forHTTPHeaderField: "Content-Type")
    request.setValue(server, forHTTPHeaderField: "Origin")
    request.httpBody = data

    let (answer, response) = try await URLSession.shared.data(for: request)
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0

    guard (200..<300).contains(status) else {
      throw Refused(description: "\(path) answered \(status): \(String(decoding: answer, as: UTF8.self))")
    }

    return try JSONDecoder().decode(Answer.self, from: answer)
  }

  private static func url(_ path: String, on server: String) throws -> URL {
    try XCTUnwrap(URL(string: "\(server)\(path)"))
  }
}

@MainActor
extension XCTestCase {
  func shot(_ name: String) {
    let image = XCUIScreen.main.screenshot()
    let attachment = XCTAttachment(screenshot: image)

    attachment.name = name
    attachment.lifetime = .keepAlways
    add(attachment)

    if let directory = Demo.shots {
      try? image.pngRepresentation.write(to: URL(fileURLWithPath: directory).appending(path: "\(name).png"))
    }
  }

  /// Prepends `exists == true` because reading a property on a nonexistent element fails the test.
  func waitUntil(_ element: XCUIElement, _ format: String, timeout: TimeInterval = 5) -> Bool {
    let holds = XCTNSPredicateExpectation(
      predicate: NSPredicate(format: "exists == true AND (\(format))"), object: element)

    return XCTWaiter().wait(for: [holds], timeout: timeout) == .completed
  }

  func waitUntil(timeout: TimeInterval = 5, _ condition: @escaping () -> Bool) -> Bool {
    let holds = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in condition() }, object: nil)

    return XCTWaiter().wait(for: [holds], timeout: timeout) == .completed
  }

  func hittable(_ element: XCUIElement, timeout: TimeInterval = 5) -> Bool {
    waitUntil(element, "isHittable == true", timeout: timeout)
  }

  func startChat(_ content: String) async throws -> String {
    struct NewChat: Encodable {
      let content: String
      let mode = "folder"
    }

    struct Started: Decodable { let key: String }

    let started: Started = try await DemoAPI.post("/api/chats", NewChat(content: content))

    return started.key
  }

  func sendFromElsewhere(_ content: String, to key: String) async throws {
    var request = URLRequest(url: try XCTUnwrap(URL(string: "\(Demo.server)/api/tickets/\(key)/messages")))

    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue(Demo.server, forHTTPHeaderField: "Origin")
    request.httpBody = try JSONEncoder().encode(["content": content, "requestId": UUID().uuidString])

    let (_, response) = try await URLSession.shared.data(for: request)

    XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 202)
  }
}

@MainActor
class DemoTestCase: XCTestCase {
  var app: XCUIApplication!

  var springboard: XCUIApplication { XCUIApplication(bundleIdentifier: "com.apple.springboard") }

  override func setUp() async throws {
    continueAfterFailure = false
    app = XCUIApplication()
    // Each test starts on this Visor, not one a test before it switched to.
    app.launchArguments = ["-VisorServer", Demo.server, "-shownInstance", ""] + Demo.header
    addUIInterruptionMonitor(withDescription: "Permissions") { alert in
      alert.buttons["Allow"].firstMatch.tap()

      return true
    }
  }

  func visit(_ link: String, _ arguments: [String] = [], on server: String = Demo.server) {
    app.terminate()
    app.launchArguments =
      ["-VisorServer", server, "-shownInstance", "", "-VisorOpen", link] + Demo.header + arguments
    app.launch()
  }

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

  func reveal(_ element: XCUIElement, swipes: Int = 5) -> Bool {
    for _ in 0..<swipes where !(element.exists && element.isHittable) { app.swipeUp() }

    return hittable(element, timeout: 2)
  }

  func show(_ segment: String, in picker: String = "git-mode") {
    let button = app.segmentedControls[picker].buttons.matching(
      NSPredicate(format: "label BEGINSWITH %@", segment)
    ).firstMatch

    XCTAssertTrue(button.waitForExistence(timeout: 10))
    button.tap()
  }

  func pullForGoTo() {
    let bar = app.navigationBars.firstMatch
    let start = bar.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))

    XCTAssertTrue(bar.waitForExistence(timeout: 15))
    start.press(forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: 140)))
  }

  func scrolled(from element: XCUIElement) -> CGFloat {
    let top = element.frame.minY

    element.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5))
      .press(
        forDuration: 0.05, thenDragTo: element.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: -4)),
        withVelocity: .slow, thenHoldForDuration: 0.3)

    return top - element.frame.minY
  }

  func labelled(_ prefix: String) -> XCUIElement {
    app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch
  }
}
