import XCTest

/// How snappy the app feels against the demo, in Apple's own metrics, which `bun run bench --only ios`
/// reads from the result bundle. It starts the demo with `--long-chat` and names that chat in
/// `VISOR_BENCH_CHAT` and the start of its last reply in `VISOR_BENCH_REPLY`.
final class PerformanceTests: DemoTestCase {
  private var chatTitle = ""
  private var lastReply = ""

  override func setUp() async throws {
    try await super.setUp()

    let environment = ProcessInfo.processInfo.environment

    guard let title = environment["VISOR_BENCH_CHAT"], let reply = environment["VISOR_BENCH_REPLY"] else {
      throw XCTSkip("It runs from bun run bench --only ios, whose demo has the long chat it opens.")
    }

    chatTitle = title
    lastReply = reply
  }

  private var timed: XCTMeasureOptions {
    let options = XCTMeasureOptions()

    options.invocationOptions = [.manuallyStart, .manuallyStop]

    return options
  }

  private var homeRow: XCUIElement { app.buttons.matching(identifier: "need-row").firstMatch }

  // oxlint-disable-next-line visor/comments
  // SelectableLine wraps a non-editable UITextView, so XCTest exposes its text in `value`.
  private var latestTurn: XCUIElement {
    app.textViews.matching(NSPredicate(format: "value BEGINSWITH %@", lastReply)).firstMatch
  }

  private func openChats() {
    visit("visor://chats")
    XCTAssertTrue(app.navigationBars["Chats"].waitForExistence(timeout: 15))
  }

  /// The long chat's row, which waits for the owner, so the list may fold it under Show more.
  private func longChatRow() -> XCUIElement {
    let row = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", chatTitle)).firstMatch
    let more = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Show '")).firstMatch

    if !hittable(row, timeout: 5) && more.exists { more.tap() }

    XCTAssertTrue(hittable(row, timeout: 10), "The chat list has no long chat")

    return row
  }

  private func openLongChat() {
    longChatRow().tap()
    XCTAssertTrue(latestTurn.waitForExistence(timeout: 15), "The long chat didn't show its latest turn")
  }

  private func backToChats() {
    app.navigationBars.buttons.firstMatch.tap()
  }

  func testColdLaunch() {
    measure(metrics: [XCTApplicationLaunchMetric(waitUntilResponsive: true)]) {
      app.launch()
    }
  }

  func testLaunchToContent() {
    measure(metrics: [XCTClockMetric()], options: timed) {
      app.terminate()
      startMeasuring()
      app.launch()
      XCTAssertTrue(homeRow.waitForExistence(timeout: 15), "Home showed no demo data")
      stopMeasuring()
    }
  }

  // The app's metrics follow the process running when they're made, counting only between
  // startMeasuring and stopMeasuring. Made before a launch, or kept across a relaunch, they report
  // the new process's totals since it launched instead, so these tests launch once, first.

  /// Reopens the long chat from the chat list in the same process each time.
  func testOpenLongChat() {
    openChats()

    measure(metrics: [XCTClockMetric(), XCTHitchMetric(application: app)], options: timed) {
      let row = longChatRow()

      startMeasuring()
      row.tap()
      XCTAssertTrue(latestTurn.waitForExistence(timeout: 15), "The long chat didn't show its latest turn")
      stopMeasuring()
      backToChats()
    }
  }

  /// Flicks back through the transcript, which loads earlier pages as it goes, from its latest turn
  /// each time.
  func testScrollLongChat() {
    openChats()
    openLongChat()

    measure(
      metrics: [XCTOSSignpostMetric.scrollingAndDecelerationMetric, XCTCPUMetric(application: app)], options: timed
    ) {
      startMeasuring()

      for _ in 0..<6 { app.swipeDown(velocity: .fast) }

      stopMeasuring()
      backToChats()
      openLongChat()
    }
  }

  // oxlint-disable-next-line visor/comments
  /// The demo's scripted model streams about 5 KB for "explain it at length", into the long chat.
  /// XCTest runs a class's tests in name order, so the turns it adds come after the tests that only
  /// read the chat.
  func testStreamReply() throws {
    try requireWritableDemo()

    let stop = app.buttons["Stop"].firstMatch
    let composer = app.buttons["composer-field"]

    openChats()
    // The reply each iteration adds is the chat's latest turn, so the composer says it's open.
    longChatRow().tap()
    XCTAssertTrue(composer.waitForExistence(timeout: 15))

    measure(metrics: [XCTHitchMetric(application: app), XCTCPUMetric(application: app)], options: timed) {
      // After a send the composer stays open and focused.
      if composer.exists { composer.tap() }

      app.typeText("Explain it at length.")
      startMeasuring()
      app.buttons["Send"].tap()
      XCTAssertTrue(stop.waitForExistence(timeout: 10), "The reply didn't start")
      XCTAssertTrue(stop.waitForNonExistence(timeout: 60), "The reply didn't finish")
      stopMeasuring()
    }
  }

  // oxlint-disable-next-line visor/comments
  /// From the start of the demo's 20 KB reply to "explain every chamber" until it finishes, with two
  /// flicks back through the long chat on the way. The flicks close the composer and its Stop, so the
  /// title's Working says when the reply ends.
  func testStreamReplyWhileScrolling() throws {
    try requireWritableDemo()

    let working = app.navigationBars.buttons.matching(NSPredicate(format: "label CONTAINS 'Working'")).firstMatch
    let composer = app.buttons["composer-field"]

    openChats()
    longChatRow().tap()
    XCTAssertTrue(composer.waitForExistence(timeout: 15))

    measure(metrics: [XCTCPUMetric(application: app), XCTHitchMetric(application: app)], options: timed) {
      if composer.exists { composer.tap() }

      app.typeText("Explain every chamber at length.")
      app.buttons["Send"].tap()
      XCTAssertTrue(working.waitForExistence(timeout: 10), "The reply didn't start")
      startMeasuring()

      for _ in 0..<2 { app.swipeDown(velocity: .fast) }

      XCTAssertTrue(working.waitForNonExistence(timeout: 60), "The reply didn't finish")
      stopMeasuring()
      backToChats()
      longChatRow().tap()
      XCTAssertTrue(composer.waitForExistence(timeout: 15))
    }
  }

  /// What the app holds after a walk through Home, the chat list and the long chat, and its peak on
  /// the way, walking again in the same process each time.
  func testMemoryAfterBrowsing() {
    app.launch()
    XCTAssertTrue(homeRow.waitForExistence(timeout: 15), "Home showed no demo data")

    measure(metrics: [XCTMemoryMetric(application: app)], options: timed) {
      startMeasuring()
      app.tabBars.buttons["Chats"].tap()
      openLongChat()

      for _ in 0..<3 { app.swipeDown(velocity: .fast) }

      app.navigationBars.buttons.firstMatch.tap()
      app.tabBars.buttons["Home"].tap()
      XCTAssertTrue(homeRow.waitForExistence(timeout: 5))
      stopMeasuring()
    }
  }
}
