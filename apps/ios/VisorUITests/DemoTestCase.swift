import VisorKit
import XCTest

/// What the UI tests run against, from the test runner's environment. xcodebuild passes each one
/// with `TEST_RUNNER_` in front of its name.
enum Demo {
  private static let environment = ProcessInfo.processInfo.environment

  static let server = environment["VISOR_SERVER"] ?? "http://127.0.0.1:3142"
  /// The demo standing in for GLaDOS with its fixture Rex, which `bun run ios:ui` starts.
  static let linkedServer = environment["VISOR_LINKED_SERVER"]
  /// The demo linked to GLaDOS whose Rex server is its own, which `bun run ios:ui` starts.
  static let rexServer = environment["VISOR_REX_SERVER"] ?? server
  static let shots = environment["VISOR_SHOTS"]
  /// `VISOR_DEMO_HEADER`, `Name: value`, is the header the bench's gate in front of a demo on the
  /// Mac's LAN address lets in.
  static let header = environment["VISOR_DEMO_HEADER"].map { ["-VisorHeader", $0] } ?? []
  // oxlint-disable-next-line visor/comments -- the system's note on an icon change
  /// Keeps the icon put: one that follows the demo's theme makes the system note the change in an alert over the app,
  /// whenever the theme arrives, and the simulator keeps the icon from one test to the next.
  static let steadyIcon = ["-iconFollowsTheme", "<false/>"]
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
    try await send("POST", path, data: data, type: type, on: server)
  }

  static func put<Answer: Decodable & Sendable>(
    _ path: String, _ body: some Encodable & Sendable, on server: String = Demo.server
  ) async throws -> Answer {
    try await send("PUT", path, data: try JSONEncoder().encode(body), type: "application/json", on: server)
  }

  private static func send<Answer: Decodable & Sendable>(
    _ method: String, _ path: String, data: Data, type: String, on server: String
  ) async throws -> Answer {
    var request = URLRequest(url: try url(path, on: server))

    request.httpMethod = method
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

  func worktree(_ branch: String) async throws -> String {
    struct Directory: Decodable { let path: String }

    let directories: [Directory] = try await DemoAPI.get("/api/code/folders")

    return try XCTUnwrap(
      directories.first { $0.path.hasSuffix("/\(branch)") }?.path, "The demo lists no \(branch) worktree.")
  }

  func codeFilePath(_ path: String, in folder: String) throws -> String {
    var link = URLComponents()

    link.path = "/api/code/file"
    link.queryItems = [.init(name: "folder", value: folder), .init(name: "path", value: path)]

    return try XCTUnwrap(link.string)
  }

  func sendFromElsewhere(_ content: String, to key: String) async throws {
    struct Accepted: Decodable {}

    let _: Accepted = try await DemoAPI.post(
      "/api/tickets/\(key)/messages", ["content": content, "requestId": UUID().uuidString])
  }
}

@MainActor
class DemoTestCase: XCTestCase {
  var app: XCUIApplication!
  // oxlint-disable-next-line visor/comments -- XCUITest relaunches keep app data
  /// The app forgets what it saved the first time a test launches it with this, so no test sees what one before it
  /// changed, and the test's own relaunches keep what it saved. It also opens past the intro, which would take the
  /// test's first tap.
  nonisolated private let fresh = ["-VisorFresh", UUID().uuidString, "-VisorSkipIntro", "YES"]

  var springboard: XCUIApplication { XCUIApplication(bundleIdentifier: "com.apple.springboard") }

  override func setUp() async throws {
    continueAfterFailure = false
    app = XCUIApplication()
    app.launchArguments =
      ["-VisorServer", Demo.server, "-account.shownInstance", ""] + fresh + Demo.steadyIcon + Demo.header
    addUIInterruptionMonitor(withDescription: "Permissions") { alert in
      let allow = alert.buttons["Allow"].firstMatch

      guard allow.exists else { return false }

      allow.tap()

      return true
    }
  }

  func launchShowingGLaDOS() throws {
    app.launchArguments += ["-VisorLinkedServer", try XCTUnwrap(Demo.linkedServer, "bun run ios:ui starts GLaDOS")]
    app.launch()
    showLinkedVisor()
    XCTAssertTrue(app.buttons["Showing GLaDOS"].waitForExistence(timeout: 10), "Home didn't switch to GLaDOS")
  }

  func showLinkedVisor() {
    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForExistence(timeout: 30))
    app.buttons["Sidebar"].firstMatch.tap()
    XCTAssertTrue(app.buttons["visor-switcher"].waitForExistence(timeout: 10))
    app.buttons["visor-switcher"].tap()

    let linked = app.buttons.matching(identifier: "linked-instance").firstMatch

    XCTAssertTrue(linked.waitForExistence(timeout: 10))
    linked.tap()
  }

  // oxlint-disable-next-line visor/comments -- demos are shared within a test shard
  /// Demos are shared within a shard, so a failed run still leaves the settings as it found them.
  @discardableResult
  func restoresSettings() async throws -> SettingsSnapshot {
    let start: SettingsSnapshot = try await DemoAPI.get("/api/settings")

    addTeardownBlock {
      let now: SettingsSnapshot = try await DemoAPI.get("/api/settings")

      guard now.settings != start.settings else { return }

      let _: SettingsSnapshot = try await DemoAPI.put(
        "/api/settings", SettingsUpdate(settings: start.settings, revision: now.revision))
    }

    return start
  }

  func visit(_ link: DeepLink, _ arguments: [String] = [], on server: String = Demo.server) {
    app.terminate()
    app.launchArguments =
      ["-VisorServer", server, "-account.shownInstance", "", "-VisorOpen", link.url.absoluteString] + fresh
      + Demo.steadyIcon + Demo.header + arguments
    app.launch()
  }

  func reveal(_ element: XCUIElement, swipes: Int = 5) -> Bool {
    for _ in 0..<swipes {
      if element.exists && element.isHittable { return true }

      app.swipeUp()
    }

    return hittable(element)
  }

  func show(_ segment: String, in picker: String = "git-mode") {
    let button = app.segmentedControls[picker].buttons.matching(
      NSPredicate(format: "label BEGINSWITH %@", segment)
    ).firstMatch

    XCTAssertTrue(button.waitForExistence(timeout: 10))
    button.tap()
  }

  // oxlint-disable-next-line visor/comments -- demos are shared within a test shard, so a failed run must put settings back
  @discardableResult
  func restoresSettings() async throws -> SettingsSnapshot {
    let start: SettingsSnapshot = try await DemoAPI.get("/api/settings")

    addTeardownBlock {
      let now: SettingsSnapshot = try await DemoAPI.get("/api/settings")

      guard now.settings != start.settings else { return }

      let _: SettingsSnapshot = try await DemoAPI.put(
        "/api/settings", SettingsUpdate(settings: start.settings, revision: now.revision))
    }

    return start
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
