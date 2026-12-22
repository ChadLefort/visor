import XCTest

// oxlint-disable-next-line visor/comments -- the bench's environment variables
/// How snappy the app feels against the demo, in Apple's own metrics, which `bun run bench --only ios`
/// reads from the result bundle. It starts the demo with `--long-chat` and `--heavy-chat`, and names
/// each chat and the start of its last reply: `VISOR_BENCH_CHAT` and `VISOR_BENCH_REPLY` for the long
/// one, `VISOR_BENCH_HEAVY_CHAT` and `VISOR_BENCH_HEAVY_REPLY` for the heavy one, and the same
/// with `STUDY` and `TICKET` for the two made-up chats `--shaped-chats` adds. With
/// `VISOR_BENCH_REAL=<export>` the demo also has a real chat the owner exported, named in
/// `VISOR_BENCH_REAL_CHAT` and `VISOR_BENCH_REAL_REPLY`. Without them the real chat's tests skip.
final class PerformanceTests: DemoTestCase {
  private struct BenchChat {
    var title = ""
    var lastReply = ""
    var list = BenchList.work
  }

  private enum BenchList: String {
    case chats = "Chats"
    case work = "Work"
  }

  private var longChat = BenchChat()
  private var heavyChat = BenchChat()
  private var studyChat = BenchChat()
  private var ticketChat = BenchChat()
  private var realChat: BenchChat?

  override func setUp() async throws {
    try await super.setUp()

    let environment = ProcessInfo.processInfo.environment

    guard let title = environment["VISOR_BENCH_CHAT"], let reply = environment["VISOR_BENCH_REPLY"],
      let heavyTitle = environment["VISOR_BENCH_HEAVY_CHAT"], let heavyReply = environment["VISOR_BENCH_HEAVY_REPLY"],
      let studyTitle = environment["VISOR_BENCH_STUDY_CHAT"], let studyReply = environment["VISOR_BENCH_STUDY_REPLY"],
      let ticketTitle = environment["VISOR_BENCH_TICKET_CHAT"],
      let ticketReply = environment["VISOR_BENCH_TICKET_REPLY"]
    else {
      throw XCTSkip("It runs from bun run bench --only ios, whose demo has the chats it opens.")
    }

    longChat = BenchChat(title: title, lastReply: reply, list: .chats)
    heavyChat = BenchChat(title: heavyTitle, lastReply: heavyReply)
    studyChat = BenchChat(title: studyTitle, lastReply: studyReply)
    ticketChat = BenchChat(title: ticketTitle, lastReply: ticketReply)

    if let realTitle = environment["VISOR_BENCH_REAL_CHAT"], let realReply = environment["VISOR_BENCH_REAL_REPLY"] {
      realChat = BenchChat(title: realTitle, lastReply: realReply)
    }
  }

  private var timed: XCTMeasureOptions {
    let options = XCTMeasureOptions()

    options.invocationOptions = [.manuallyStart, .manuallyStop]

    return options
  }

  private var homeRow: XCUIElement { app.buttons.matching(identifier: "need-row").firstMatch }

  // oxlint-disable-next-line visor/comments
  // SelectableLine wraps a non-editable UITextView, so XCTest exposes its text in `value`.
  private func reply(startingWith start: String) -> XCUIElement {
    app.textViews.matching(NSPredicate(format: "value BEGINSWITH %@", start)).firstMatch
  }

  private func openList(of chat: BenchChat, _ arguments: [String] = []) {
    visit("visor://\(chat.list.rawValue.lowercased())", arguments)
    XCTAssertTrue(app.navigationBars[chat.list.rawValue].waitForExistence(timeout: 15))
  }

  private func row(of chat: BenchChat) -> XCUIElement {
    let row = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", chat.title)).firstMatch
    let more = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Show '")).firstMatch

    if !reveal(row), reveal(more) { more.tap() }

    XCTAssertTrue(reveal(row), "The chat list has no \(chat.title)")

    return row
  }

  private func open(_ chat: BenchChat) {
    row(of: chat).tap()
    XCTAssertTrue(
      reply(startingWith: chat.lastReply).waitForExistence(timeout: 15), "\(chat.title) didn't show its latest turn")
  }

  private func backToList() {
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

  private func measureOpening(_ chat: BenchChat) {
    let latest = reply(startingWith: chat.lastReply)

    openList(of: chat)

    measure(metrics: [XCTClockMetric(), XCTHitchMetric(application: app)], options: timed) {
      let chatRow = row(of: chat)

      startMeasuring()
      chatRow.tap()
      XCTAssertTrue(latest.waitForExistence(timeout: 15), "\(chat.title) didn't show its latest turn")
      stopMeasuring()
      backToList()
    }
  }

  private func measureScrolling(_ chat: BenchChat, glass: String? = nil) {
    openList(of: chat, glass.map { ["-windowGlass", $0] } ?? [])
    open(chat)

    measure(
      metrics: [XCTOSSignpostMetric.scrollingAndDecelerationMetric, XCTCPUMetric(application: app)], options: timed
    ) {
      startMeasuring()

      for _ in 0..<6 { app.swipeDown(velocity: .fast) }

      stopMeasuring()
      backToList()
      open(chat)
    }
  }

  func testOpenLongChat() { measureOpening(longChat) }

  func testScrollLongChat() { measureScrolling(longChat) }

  func testOpenHeavyChat() { measureOpening(heavyChat) }

  func testScrollHeavyChat() { measureScrolling(heavyChat) }

  // oxlint-disable-next-line visor/comments -- a simulator draws glass without the phone's GPU, so only a phone's hitches say what it costs
  func testScrollHeavyChatOnClearGlass() { measureScrolling(heavyChat, glass: "clear") }

  func testScrollHeavyChatOnSolidGlass() { measureScrolling(heavyChat, glass: "solid") }

  // oxlint-disable-next-line visor/comments
  /// The demo's scripted model answers "next pass on the chamber board" with a turn of tool calls,
  /// file writes, edits and pictures, about 27 entries added one by one to a chat whose transcript is
  /// already longer than the page the server sends. Each pass ends with a reply that counts it.
  private func measureLivePasses(into chat: BenchChat) {
    let stop = app.buttons["Stop"].firstMatch
    let composer = app.buttons["composer-field"]
    var pass = 0

    openList(of: chat)
    row(of: chat).tap()
    XCTAssertTrue(composer.waitForExistence(timeout: 15))

    measure(
      metrics: [
        XCTHitchMetric(application: app), XCTCPUMetric(application: app), XCTMemoryMetric(application: app),
      ], options: timed
    ) {
      if composer.exists { composer.tap() }

      pass += 1
      app.typeText("Run the next pass on the chamber board.")
      startMeasuring()
      app.buttons["Send"].tap()
      XCTAssertTrue(
        reply(startingWith: "Live pass \(pass) is done.").waitForExistence(timeout: 120), "Pass \(pass) didn't finish")
      XCTAssertTrue(stop.waitForNonExistence(timeout: 30), "The reply to pass \(pass) didn't finish")
      stopMeasuring()
    }
  }

  func testStreamIntoHeavyChat() { measureLivePasses(into: heavyChat) }

  func testOpenStudyChat() { measureOpening(studyChat) }

  func testScrollStudyChat() { measureScrolling(studyChat) }

  func testStreamIntoStudyChat() { measureLivePasses(into: studyChat) }

  func testOpenTicketChat() { measureOpening(ticketChat) }

  func testScrollTicketChat() { measureScrolling(ticketChat) }

  func testStreamIntoTicketChat() { measureLivePasses(into: ticketChat) }

  private func exportedChat() throws -> BenchChat {
    guard let realChat else {
      throw XCTSkip("It runs with VISOR_BENCH_REAL, which adds a real chat to the bench's demo.")
    }

    return realChat
  }

  func testOpenRealChat() throws { measureOpening(try exportedChat()) }

  func testScrollRealChat() throws { measureScrolling(try exportedChat()) }

  func testStreamIntoRealChat() throws { measureLivePasses(into: try exportedChat()) }

  // oxlint-disable-next-line visor/comments
  /// The demo's scripted model streams about 5 KB for "explain it at length", into the long chat.
  /// XCTest runs a class's tests in name order, so the turns it adds come after the tests that only
  /// read the chat.
  func testStreamReply() throws {
    let stop = app.buttons["Stop"].firstMatch
    let composer = app.buttons["composer-field"]

    openList(of: longChat)
    row(of: longChat).tap()
    XCTAssertTrue(composer.waitForExistence(timeout: 15))

    measure(metrics: [XCTHitchMetric(application: app), XCTCPUMetric(application: app)], options: timed) {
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
    let working = app.navigationBars.buttons.matching(NSPredicate(format: "label CONTAINS 'Working'")).firstMatch
    let composer = app.buttons["composer-field"]

    openList(of: longChat)
    row(of: longChat).tap()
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
      backToList()
      row(of: longChat).tap()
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
      open(longChat)

      for _ in 0..<3 { app.swipeDown(velocity: .fast) }

      app.navigationBars.buttons.firstMatch.tap()
      app.tabBars.buttons["Home"].tap()
      XCTAssertTrue(homeRow.waitForExistence(timeout: 5))
      stopMeasuring()
    }
  }
}
