import AVFoundation
import VisorKit
import XCTest

final class ConversationTests: DemoTestCase {
  private func showing(_ text: String) -> XCUIElement {
    app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
  }

  func testArtifact() throws {
    visit(.chat("TEST-431"))

    let compose = app.buttons["composer-field"]

    XCTAssertTrue(compose.waitForExistence(timeout: 60))
    compose.tap()
    app.typeText("/btw Give me three takes on the chamber cards for phones.")
    app.buttons["Send"].tap()

    let card = app.buttons["Open Chamber cards: three takes"].firstMatch
    let grabber = app.buttons["Sheet Grabber"].firstMatch

    XCTAssertTrue(card.waitForExistence(timeout: 30), "The side chat showed no artifact card")
    XCTAssertTrue(showing("hides behind a tap.").waitForExistence(timeout: 30), "The side chat's reply didn't finish")
    grabber.tap()
    XCTAssertTrue(waitUntil(grabber, "value == 'Expanded'"), "The side chat didn't expand")
    XCTAssertTrue(hittable(card), "The artifact card isn't in reach")
    card.tap()

    let page = app.webViews.descendants(matching: .any)
      .matching(NSPredicate(format: "label BEGINSWITH 'The same chambers'")).firstMatch

    let problem = app.staticTexts["Can't show the artifact"].firstMatch

    // oxlint-disable-next-line visor/comments -- the simulator took 14 s to start WebKit's processes on a loaded Mac
    // A loaded Mac can take over 15 s to start the simulator's first web page, so the viewer's own limit decides.
    XCTAssertTrue(waitUntil(timeout: 75) { page.exists || problem.exists }, "The viewer never stopped loading")
    XCTAssertFalse(problem.exists, "The artifact opened no page")

    let more = app.navigationBars["Chamber cards: three takes"].buttons["More"]

    XCTAssertTrue(hittable(more), "The viewer has no More menu")
    more.tap()

    let delete = app.buttons["Delete"].firstMatch

    XCTAssertTrue(hittable(delete), "The More menu has no Delete")
    delete.tap()

    let confirm = app.buttons["Delete"].firstMatch

    XCTAssertTrue(hittable(confirm), "Delete asked nothing")
    confirm.tap()
    XCTAssertTrue(
      app.buttons["Chamber cards: three takes, deleted"].firstMatch.waitForExistence(timeout: 10),
      "The card didn't say the artifact was deleted")
  }

  func testInlineArtifact() async throws {
    visit(.chat(try await startChat("Show me the tests per chamber.")))

    let page = app.webViews.firstMatch
    let lastWeek = page.switches["Last week"].firstMatch
    let open = app.buttons["Open Tests per chamber"].firstMatch

    XCTAssertTrue(lastWeek.waitForExistence(timeout: 75), "The page didn't show in the chat")
    XCTAssertTrue(hittable(open), "The page has no Open button")

    let footer = open.frame.minY

    lastWeek.tap()
    XCTAssertTrue(
      page.staticTexts["Chamber 11"].firstMatch.waitForExistence(timeout: 5), "The page's button did nothing")
    XCTAssertTrue(waitUntil { open.frame.minY > footer }, "The row didn't grow with its page")
    open.tap()
    XCTAssertTrue(
      app.navigationBars["Tests per chamber"].waitForExistence(timeout: 10), "The page didn't open full screen")
  }

  func testMedia() async throws {
    let text = try await upload("chamber notes.txt", Data("Chamber 09: the companion cube stays put.\n".utf8))
    let voice = try await upload("memo.m4a", try tone())

    visit(.chat(try await startChat(UploadedFile.withFiles("Here are my notes and a memo.", [text, voice]))))

    let notes = app.buttons["Open chamber notes.txt"].firstMatch

    XCTAssertTrue(notes.waitForExistence(timeout: 15))
    notes.tap()
    XCTAssertTrue(showing("Chamber 09").waitForExistence(timeout: 10), "The text file didn't open")
    app.buttons["Close"].firstMatch.tap()

    let memo = app.buttons["Open memo.m4a"].firstMatch

    XCTAssertTrue(memo.waitForExistence(timeout: 5))
    memo.tap()

    let play = app.buttons["Play memo.m4a"]

    XCTAssertTrue(play.waitForExistence(timeout: 5))
    play.tap()
    XCTAssertTrue(app.buttons["Pause memo.m4a"].waitForExistence(timeout: 5), "The memo didn't play")
    app.buttons["Close"].firstMatch.tap()

    visit(.chat(try await startChat("What's my morning briefing?")))
    XCTAssertTrue(showing("☕ Home").waitForExistence(timeout: 30), "The briefing didn't arrive")

    let picture = app.buttons["Open the picture"].firstMatch

    for _ in 0..<6 where !picture.exists || picture.frame.minY < 200 { app.swipeDown() }

    XCTAssertTrue(hittable(picture), "The briefing's picture isn't in reach")
    picture.tap()
    XCTAssertTrue(app.buttons["Copy"].waitForExistence(timeout: 5), "The picture opened no viewer")
    app.buttons["Close"].firstMatch.tap()

    visit(.chat("TEST-436"))

    let mockup = app.buttons["Open the picture"].firstMatch

    XCTAssertTrue(mockup.waitForExistence(timeout: 15), "The tool's picture isn't in the transcript")

    for _ in 0..<6 where !mockup.isHittable { app.swipeDown() }

    XCTAssertTrue(mockup.isHittable, "The tool's picture isn't in reach")
  }

  func testLeadingModelMentionSwitchesModel() async throws {
    visit(.chat(try await startChat("Plan the chamber tour")))

    let compose = app.buttons["composer-field"]

    XCTAssertTrue(compose.waitForExistence(timeout: 20))
    compose.tap()
    XCTAssertTrue(
      modelChip("Claude Opus 5.6").waitForExistence(timeout: 10), "The chat didn't start on the demo's model")
    app.typeText("@astra")

    let option = app.buttons.matching(NSPredicate(format: "label BEGINSWITH '@GPT-6.3 Astra'")).firstMatch

    XCTAssertTrue(hittable(option), "The mention panel didn't offer GPT-6.3 Astra")
    option.tap()

    let level = app.buttons.matching(
      NSPredicate(format: "label BEGINSWITH '@GPT-6.3 Astra' AND label CONTAINS 'Default thinking'")
    ).firstMatch

    XCTAssertTrue(hittable(level), "The mention panel didn't ask how much it thinks")
    level.tap()
    app.typeText("review the chamber plan")
    app.buttons["Send"].tap()
    XCTAssertTrue(
      modelChip("GPT-6.3 Astra").waitForExistence(timeout: 15), "The leading model mention didn't switch the model")
  }

  func testMentionInANewChat() {
    visit(.newChat)
    XCTAssertTrue(app.buttons["Send"].waitForExistence(timeout: 20))
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "The new chat didn't take the keyboard")
    app.typeText("ask @astra")

    let option = app.buttons.matching(NSPredicate(format: "label BEGINSWITH '@GPT-6.3 Astra'")).firstMatch

    XCTAssertTrue(hittable(option), "The mention panel didn't open in a new chat")
  }

  private func modelChip(_ name: String) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Model \(name),")).firstMatch
  }

  func testQuestionAndReplies() async throws {
    let option = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'By area'")).firstMatch

    visit(.chat(try await startChat("Draft this week's changelog")))
    XCTAssertTrue(option.waitForExistence(timeout: 20))
    option.tap()

    let reply = app.buttons["Make it shorter"].firstMatch

    XCTAssertTrue(reply.waitForExistence(timeout: 20))
    XCTAssertFalse(option.exists)
    reply.tap()
    XCTAssertTrue(reply.waitForNonExistence(timeout: 10))

    visit(.chat(try await startChat("Draft this week's changelog")))

    let own = app.textFields["Your own answer"].firstMatch

    XCTAssertTrue(own.waitForExistence(timeout: 20))
    own.tap()
    app.typeText("Group it by team")
    app.buttons["Send answer"].firstMatch.tap()
    XCTAssertTrue(app.staticTexts["Group it by team"].waitForExistence(timeout: 10))
    XCTAssertTrue(app.buttons["Make it shorter"].waitForExistence(timeout: 20))
  }

  func testMessagesTakeTheSidesVisorPicks() async throws {
    struct Listed: Decodable, Sendable { let appearance: JSONValue }

    let prompt = "Which side does this sit on?"
    let start = "Here is a first draft:"
    let listed: Listed = try await DemoAPI.get("/api/dashboard")
    let appearance = try XCTUnwrap(listed.appearance.object, "The dashboard has no appearance")
    let before = appearance["messageSides"]?.bool ?? false

    visit(.chat(try await startChat(prompt)))
    XCTAssertTrue(waitUntil(timeout: 30) { self.bubble() != nil && self.lowest(start) != nil }, "No reply came")

    let mine = try XCTUnwrap(bubble())
    let reply = try XCTUnwrap(lowest(start))
    let right = app.windows.firstMatch.frame.maxX

    // oxlint-disable-next-line visor/comments -- SwiftUI accessibility frames differ from drawn bounds
    // SwiftUI frames the bubble's element around its text and the row's avatar, not the drawn bubble, so the
    // test checks which side it sits on rather than its edge.
    XCTAssertTrue(
      mine.minX < reply.minX + 40 && right - mine.maxX > 80,
      "Off, the owner's message didn't sit on the reply's side: \(mine) \(reply)")

    addTeardownBlock {
      let restored: Dashboard.Appearance = try await DemoAPI.post("/api/appearance", JSONValue.object(appearance))

      XCTAssertEqual(restored.messageSides ?? false, before)
    }

    let saved: Dashboard.Appearance = try await DemoAPI.post(
      "/api/appearance", JSONValue.object(appearance.merging(["messageSides": .bool(true)]) { $1 }))

    XCTAssertEqual(saved.messageSides, true)

    XCTAssertTrue(
      waitUntil(timeout: 15) {
        guard let mine = self.bubble(), let reply = self.lowest(start) else { return false }

        return mine.minX > reply.minX + 40 && right - mine.maxX < 80
      },
      "On, the owner's message didn't move right: \(String(describing: self.bubble()))")
  }

  private func bubble() -> CGRect? {
    app.otherElements.matching(identifier: "owner-message").allElementsBoundByIndex.map(\.frame)
      .filter { !$0.isEmpty }.max { $0.maxY < $1.maxY }
  }

  private func lowest(_ start: String) -> CGRect? {
    let types = [XCUIElement.ElementType.staticText.rawValue, XCUIElement.ElementType.textView.rawValue]

    return app.descendants(matching: .any)
      .matching(
        NSPredicate(format: "elementType IN %@ AND (label BEGINSWITH %@ OR value BEGINSWITH %@)", types, start, start)
      )
      .allElementsBoundByIndex.map(\.frame).filter { !$0.isEmpty }.max { $0.maxY < $1.maxY }
  }

  func testTranscriptFollowsRepliesItDidNotSend() async throws {
    visit(.chat("TEST-428"))
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 15))

    let run = UUID().uuidString.prefix(8)
    let latest = app.buttons["Latest message"]

    for away in [false, true] {
      if away { XCUIDevice.shared.press(.home) }

      var last = ""

      for turn in 1...3 {
        last = "Arrived \(away ? "away" : "open") \(turn) of \(run): summarise the chamber results in a few paragraphs."
        try await sendFromElsewhere(last, to: "TEST-428")
      }

      if away { app.activate() }

      let reply = labelled("Noted: \"\(last)")
      let composer = app.buttons["composer-field"].firstMatch

      XCTAssertTrue(reply.waitForExistence(timeout: 30))
      XCTAssertTrue(
        waitUntil(timeout: 5) { reply.frame.maxY <= composer.frame.minY },
        "Stopped short of the latest reply: away \(away) reply \(reply.frame) composer \(composer.frame)")
      XCTAssertFalse(latest.exists)
    }

    app.swipeDown()
    XCTAssertTrue(latest.waitForExistence(timeout: 5))
    try await expectNotPulled(by: "Arrived while reading \(run): summarise the chamber results.")

    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0)).withOffset(CGVector(dx: 0, dy: 8)).tap()
    XCTAssertTrue(latest.waitForExistence(timeout: 5), "The status bar's scroll kept following")
    try await expectNotPulled(by: "Arrived at the top \(run): summarise the chamber results.")
  }

  // oxlint-disable-next-line visor/comments -- UIKit draws no row off screen
  /// Sends `content` while the reader is away from the latest reply, then follows the arrow down to its reply once
  /// Visor holds it. The reply lands below the screen, where the transcript draws no row for it, so the chat's stream
  /// says when it's there.
  private func expectNotPulled(by content: String) async throws {
    let latest = app.buttons["Latest message"]

    try await sendFromElsewhere(content, to: "TEST-428")
    try await waitForReply(to: content, in: "TEST-428")
    XCTAssertTrue(latest.exists, "A reply pulled the reader to it: \(content)")
    latest.tap()
    XCTAssertTrue(latest.waitForNonExistence(timeout: 5), "The arrow didn't scroll down")
    XCTAssertTrue(labelled("Noted: \"\(content)").waitForExistence(timeout: 5), "The reply never reached the app")
  }

  private func waitForReply(to sent: String, in key: String) async throws {
    struct Opened: Decodable {
      struct Chat: Decodable { let messages: [Said] }

      struct Said: Decodable { let text: String? }

      let value: Chat
    }

    let url = try XCTUnwrap(URL(string: "\(Demo.server)/api/tickets/\(key)/events"))
    let deadline = Date.now.addingTimeInterval(30)

    while Date.now < deadline {
      let (events, _) = try await URLSession.shared.bytes(from: url)

      // oxlint-disable-next-line visor/comments -- the server's chat stream opens with the whole chat
      // A chat's stream opens with all of the chat, so its first event is enough.
      for try await line in events.lines where line.hasPrefix("data: ") {
        let opened = try JSONDecoder().decode(Opened.self, from: Data(line.dropFirst(6).utf8))

        if opened.value.messages.contains(where: { $0.text?.hasPrefix("Noted: \"\(sent)") == true }) { return }

        break
      }

      try await Task.sleep(for: .milliseconds(250))
    }

    XCTFail("Visor never replied to \(sent)")
  }

  private func upload(_ name: String, _ data: Data) async throws -> UploadedFile {
    let query = try XCTUnwrap(name.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed))

    return try await DemoAPI.post("/api/uploads?name=\(query)", data: data, type: "application/octet-stream")
  }

  private func tone() throws -> Data {
    let url = FileManager.default.temporaryDirectory.appending(path: "\(UUID().uuidString).m4a")
    let format = try XCTUnwrap(AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1))
    let buffer = try XCTUnwrap(AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 88_200))
    let samples = try XCTUnwrap(buffer.floatChannelData)[0]

    buffer.frameLength = buffer.frameCapacity

    for frame in 0..<Int(buffer.frameLength) { samples[frame] = 0.2 * sinf(2 * .pi * 440 * Float(frame) / 44_100) }

    do {
      let file = try AVAudioFile(
        forWriting: url,
        settings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 44_100, AVNumberOfChannelsKey: 1])

      try file.write(from: buffer)
    }

    defer { try? FileManager.default.removeItem(at: url) }

    return try Data(contentsOf: url)
  }
}
