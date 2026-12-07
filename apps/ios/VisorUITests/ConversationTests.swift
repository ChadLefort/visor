import AVFoundation
import XCTest

final class ConversationTests: DemoTestCase {
  func testConversationSheetsAndMenus() {
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-428"]
    app.launch()

    let compose = app.buttons["composer-field"]

    XCTAssertTrue(compose.waitForExistence(timeout: 15))
    shot("tour-dock")
    app.swipeDown()
    XCTAssertTrue(hittable(compose))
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

  func testToolSheetAndSideChat() throws {
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-428"]
    app.launch()

    let batch = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Edited a file'")).firstMatch

    XCTAssertTrue(batch.waitForExistence(timeout: 15))
    batch.tap()

    let call = app.staticTexts["src/login.ts"].firstMatch

    XCTAssertTrue(call.waitForExistence(timeout: 5))
    call.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()

    let close = app.buttons["Close"].firstMatch

    XCTAssertTrue(hittable(close), "The call opened no sheet")
    shot("tour-tool-sheet")
    close.tap()

    if !app.buttons["composer-field"].waitForExistence(timeout: 3) {
      app.swipeDown(velocity: .fast)
    }

    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 5))
    app.buttons["composer-field"].tap()
    app.typeText("/btw does the redirect ever hang?")
    shot("tour-slash-typed")
    app.buttons["Send"].tap()

    let question = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'does the redirect ever hang?'"))
      .firstMatch

    XCTAssertTrue(question.waitForExistence(timeout: 15), "The side chat didn't start")
    shot("tour-btw")
  }

  func testArtifact() throws {
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-431"]
    app.launch()

    let compose = app.buttons["composer-field"]

    XCTAssertTrue(compose.waitForExistence(timeout: 60))
    compose.tap()
    app.typeText("/btw Give me three takes on the chamber cards for phones.")
    app.buttons["Send"].tap()

    let card = app.buttons["Open Chamber cards: three takes"].firstMatch
    let replied = app.textViews.matching(NSPredicate(format: "label CONTAINS 'hides behind a tap.'")).firstMatch
    let grabber = app.buttons["Sheet Grabber"].firstMatch

    XCTAssertTrue(card.waitForExistence(timeout: 30), "The side chat showed no artifact card")
    XCTAssertTrue(replied.waitForExistence(timeout: 30), "The side chat's reply didn't finish")
    grabber.tap()
    XCTAssertTrue(waitUntil(grabber, "value == 'Expanded'"), "The side chat didn't expand")
    XCTAssertTrue(hittable(card), "The artifact card isn't in reach")
    card.tap()

    let page = app.webViews.descendants(matching: .any)
      .matching(NSPredicate(format: "label BEGINSWITH 'The same four chambers'")).firstMatch

    XCTAssertTrue(page.waitForExistence(timeout: 15), "The artifact opened no page")
    XCTAssertFalse(app.staticTexts["Can't show the artifact"].exists)
    shot("artifact")

    let more = app.navigationBars["Chamber cards: three takes"].buttons["More"]

    XCTAssertTrue(hittable(more), "The viewer has no More menu")
    more.tap()

    let delete = app.buttons["Delete"].firstMatch

    XCTAssertTrue(hittable(delete), "The More menu has no Delete")
    delete.tap()

    let confirm = app.buttons["Delete"].firstMatch

    XCTAssertTrue(hittable(confirm), "Delete asked nothing")
    shot("artifact-delete")
    confirm.tap()
    XCTAssertTrue(
      app.buttons["Chamber cards: three takes, deleted"].firstMatch.waitForExistence(timeout: 10),
      "The card didn't say the artifact was deleted")
  }

  func testSearch() {
    app.launch()

    pullForGoTo()
    XCTAssertTrue(app.searchFields.firstMatch.waitForExistence(timeout: 5))
    shot("tour-palette")
    app.searchFields.firstMatch.tap()
    app.typeText("login")
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'login'")).firstMatch.waitForExistence(timeout: 5),
      "Searching found nothing about the login")
    shot("tour-search")
  }

  func testFileChip() throws {
    let id = "0123456789abcdef0123456789abcdef"

    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-431"]
    app.launchEnvironment["VisorDraft"] = "Here's the log.\n\n📎 build.log (2.0 KB) /p/uploads/\(id)/build.log"
    app.launch()

    let send = app.buttons["Send"]

    XCTAssertTrue(send.waitForExistence(timeout: 60))
    send.tap()
    XCTAssertTrue(app.buttons["Open build.log"].waitForExistence(timeout: 10))
    shot("tour-file-chip")
  }

  func testConversationMenu() {
    app.launchArguments += ["-VisorOpen", "visor://chats"]
    app.launch()
    XCTAssertTrue(app.navigationBars["Chats"].waitForExistence(timeout: 15))

    let row = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-429'")).firstMatch
    let pin = app.buttons["Pin"].firstMatch
    let unpin = app.buttons["Unpin"].firstMatch

    XCTAssertTrue(hittable(row, timeout: 10))
    row.press(forDuration: 1.5)
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label IN {'Pin', 'Unpin'}")).firstMatch.waitForExistence(
        timeout: 5))
    shot("menu-conversation")

    if unpin.exists {
      unpin.tap()
      XCTAssertTrue(unpin.waitForNonExistence(timeout: 5))
      row.press(forDuration: 1.5)
    }

    XCTAssertTrue(pin.waitForExistence(timeout: 3))
    pin.tap()
    app.tabBars.buttons["Home"].tap()
    app.buttons["Sidebar"].firstMatch.tap()

    let pinned = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-429'")).firstMatch

    XCTAssertTrue(hittable(pinned), "The slide-out doesn't list the pinned chat")
    shot("menu-pinned")

    pinned.press(forDuration: 1.2)
    app.buttons["Unpin"].firstMatch.tap()
  }

  // oxlint-disable-next-line visor/comments
  // A Live Activity's Reply opens the composer, since an intent there can't take text.
  func testReplyOpensTheComposer() {
    app.launchArguments += ["-VisorOpen", "visor://reply/TEST-428"]
    launchPastIconNote()

    let focused = app.descendants(matching: .any).matching(NSPredicate(format: "hasKeyboardFocus == true")).firstMatch

    XCTAssertTrue(focused.waitForExistence(timeout: 15))
    shot("island-reply-composer")
  }

  func testMedia() async throws {
    let briefing = try await startChat("What's my morning briefing?")
    let text = try await upload("chamber notes.txt", Data("Chamber 09: the companion cube stays put.\n".utf8))
    let voice = try await upload("memo.m4a", try tone())
    let media = try await startChat(
      (["Here are my notes and a memo."] + [text, voice].map(\.line)).joined(separator: "\n"))

    visit("visor://chat/\(briefing)")
    XCTAssertTrue(
      app.textViews.matching(NSPredicate(format: "value CONTAINS '☕ Home'")).firstMatch.waitForExistence(timeout: 30))
    shot("media-briefing")
    app.swipeUp()
    shot("media-briefing-more")

    let picture = app.buttons["Open the picture"].firstMatch

    for _ in 0..<6 where !picture.exists || picture.frame.minY < 200 { app.swipeDown() }

    XCTAssertTrue(picture.waitForExistence(timeout: 5))
    picture.tap()
    XCTAssertTrue(app.buttons["Copy"].waitForExistence(timeout: 5))
    shot("media-viewer")
    app.buttons["Close"].firstMatch.tap()

    visit("visor://chat/\(media)")

    let notes = app.buttons["Open chamber notes.txt"].firstMatch

    XCTAssertTrue(notes.waitForExistence(timeout: 15))
    shot("media-message")
    app.swipeDown()
    shot("media-message-top")
    notes.tap()
    XCTAssertTrue(
      app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'Chamber 09'")).firstMatch.waitForExistence(
        timeout: 10))
    shot("media-file-text")
    app.buttons["Close"].firstMatch.tap()

    let memo = app.buttons["Open memo.m4a"].firstMatch

    XCTAssertTrue(memo.waitForExistence(timeout: 5))
    memo.tap()

    let play = app.buttons["Play memo.m4a"]

    XCTAssertTrue(play.waitForExistence(timeout: 5))
    play.tap()
    XCTAssertTrue(app.buttons["Pause memo.m4a"].waitForExistence(timeout: 5), "The memo didn't play")
    shot("media-file-audio")
    app.buttons["Close"].firstMatch.tap()

    visit("visor://chat/TEST-436")

    let mockup = app.buttons["Open the picture"].firstMatch

    XCTAssertTrue(mockup.waitForExistence(timeout: 15))

    for _ in 0..<6 where !mockup.isHittable { app.swipeDown() }

    XCTAssertTrue(mockup.isHittable)
    shot("media-tool-picture")
  }

  func testQuestionAndReplies() throws {
    let option = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'By area'")).firstMatch

    askForAChangelog()
    XCTAssertTrue(option.waitForExistence(timeout: 20))
    shot("question-open")
    option.tap()

    let reply = app.buttons["Make it shorter"].firstMatch

    XCTAssertTrue(reply.waitForExistence(timeout: 20))
    XCTAssertFalse(option.exists)
    shot("question-replies")
    reply.tap()
    XCTAssertTrue(reply.waitForNonExistence(timeout: 10))

    askForAChangelog()

    let own = app.textFields["Your own answer"].firstMatch

    XCTAssertTrue(own.waitForExistence(timeout: 20))
    own.tap()
    app.typeText("Group it by team")
    shot("question-own-answer")
    app.buttons["Send answer"].firstMatch.tap()
    XCTAssertTrue(app.staticTexts["Group it by team"].waitForExistence(timeout: 10))
    XCTAssertTrue(app.buttons["Make it shorter"].waitForExistence(timeout: 20))
  }

  private func askForAChangelog() {
    visit("visor://home")

    let mascot = app.buttons["mascot-button"]

    XCTAssertTrue(mascot.waitForExistence(timeout: 15))
    mascot.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    app.typeText("Draft this week's changelog")
    app.buttons["Send"].firstMatch.tap()
  }

  func testTranscriptFollowsRepliesItDidNotSend() async throws {
    visit("visor://chat/TEST-428")
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 15))

    let run = UUID().uuidString.prefix(8)

    for away in [false, true] {
      if away { XCUIDevice.shared.press(.home) }

      var last = ""

      for turn in 1...3 {
        last = "Arrived \(away ? "away" : "open") \(turn) of \(run): summarise the chamber results in a few paragraphs."
        try await sendFromElsewhere(last, to: "TEST-428")
      }

      if away { app.activate() }

      let reply = app.descendants(matching: .any).matching(
        NSPredicate(format: "label BEGINSWITH %@", "Noted: \"\(last)")
      ).firstMatch
      let composer = app.buttons["composer-field"].firstMatch

      XCTAssertTrue(reply.waitForExistence(timeout: 30))
      XCTAssertTrue(
        waitUntil(timeout: 5) { reply.frame.maxY <= composer.frame.minY },
        "Stopped short of the latest reply: away \(away) reply \(reply.frame) composer \(composer.frame)")
      XCTAssertFalse(app.buttons["Latest message"].exists)
    }

    app.swipeDown()
    XCTAssertTrue(app.buttons["Latest message"].waitForExistence(timeout: 5))
    try await sendFromElsewhere("Arrived while reading: summarise the chamber results.", to: "TEST-428")
    XCTAssertFalse(
      waitUntil(timeout: 8) { !self.app.buttons["Latest message"].exists }, "A reply pulled the reader to the bottom")

    app.buttons["Latest message"].tap()
    XCTAssertTrue(app.buttons["Latest message"].waitForNonExistence(timeout: 5))
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0)).withOffset(CGVector(dx: 0, dy: 8)).tap()
    XCTAssertTrue(app.buttons["Latest message"].waitForExistence(timeout: 5), "The status bar's scroll kept following")
    try await sendFromElsewhere("Arrived at the top: summarise the chamber results.", to: "TEST-428")
    XCTAssertFalse(
      waitUntil(timeout: 8) { !self.app.buttons["Latest message"].exists }, "A reply pulled the reader from the top")
    app.buttons["Latest message"].tap()
    XCTAssertTrue(app.buttons["Latest message"].waitForNonExistence(timeout: 5), "The arrow didn't scroll down")
  }

  // A transcript a little taller than the screen drew nothing when it opened, though its rows had
  // frames. The demo's TEST-428 is that long after two more exchanges, so it opens again after each of
  // three and looks at the pixels. It sends, so only against a fresh demo of this test's own.
  func testLongTranscriptDraws() async throws {
    let questions = ["Can you summarise where this stands?", "And what is left after that?", "When can it ship?"]

    visit("visor://chat/TEST-428")
    XCTAssertTrue(app.buttons["composer-field"].firstMatch.waitForExistence(timeout: 15))

    let top = app.navigationBars.firstMatch.frame.maxY
    let area = CGRect(x: 0, y: top + 8, width: app.frame.width, height: 300)

    for (index, question) in questions.enumerated() {
      let reply = labelled("Noted: \"\(question)")

      try await sendFromElsewhere(question, to: "TEST-428")
      XCTAssertTrue(reply.waitForExistence(timeout: 20))
      visit("visor://chat/TEST-428")
      // oxlint-disable-next-line visor/comments
      // Asking the app for an element redraws the rows, so only screenshots are read until the pixels hold still
      // for a second, which the pulsing loading skeleton never does.
      XCTAssertTrue(drawsWhenSettled(area), "The transcript opened blank after exchange \(index + 1)")
      shot("long-transcript-\(index)-opened")
      XCTAssertTrue(reply.waitForExistence(timeout: 5))
    }
  }

  private func drawsWhenSettled(_ area: CGRect, timeout: TimeInterval = 8) -> Bool {
    let deadline = Date.now.addingTimeInterval(timeout)
    var last: [UInt8]?
    var since = Date.now

    while Date.now < deadline {
      guard let pixels = sample(XCUIScreen.main.screenshot().image, in: area) else { return false }

      if pixels != last {
        last = pixels
        since = .now
      } else if Date.now.timeIntervalSince(since) >= 1, marked(pixels) > 100 {
        return true
      }
    }

    return false
  }

  private func sample(_ screen: UIImage, in area: CGRect) -> [UInt8]? {
    let scale = screen.scale

    guard
      let cropped = screen.cgImage?.cropping(
        to: CGRect(x: area.minX * scale, y: area.minY * scale, width: area.width * scale, height: area.height * scale)),
      let context = CGContext(
        data: nil, width: 100, height: 100, bitsPerComponent: 8, bytesPerRow: 400,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
      let data = context.data?.assumingMemoryBound(to: UInt8.self)
    else { return nil }

    context.draw(cropped, in: CGRect(x: 0, y: 0, width: 100, height: 100))

    return Array(UnsafeBufferPointer(start: data, count: 40_000))
  }

  private func marked(_ pixels: [UInt8]) -> Int {
    let background = (0..<3).map { Int(pixels[$0]) }

    return (0..<10_000).count(where: { pixel in
      (0..<3).contains { abs(Int(pixels[pixel * 4 + $0]) - background[$0]) > 24 }
    })
  }

  private struct Uploaded: Decodable {
    let name: String
    let size: Double
    let path: String

    // oxlint-disable-next-line visor/comments
    /// How a message lists a file it sends, as `withFiles` in `packages/shared/src/composer/uploads.ts` writes it.
    var line: String {
      let sized =
        switch size {
        case ..<1024: "\(Int(size)) B"
        case ..<(1024 * 1024): String(format: "%.1f KB", size / 1024)
        default: String(format: "%.1f MB", size / 1024 / 1024)
        }

      return "📎 \(name) (\(sized)) \(path)"
    }
  }

  private func startChat(_ content: String) async throws -> String {
    struct NewChat: Encodable {
      let content: String
      let mode = "folder"
    }

    struct Started: Decodable { let key: String }

    let started: Started = try await DemoAPI.post("/api/chats", NewChat(content: content))

    return started.key
  }

  private func upload(_ name: String, _ data: Data) async throws -> Uploaded {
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
