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

    let batch = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Read a file'")).firstMatch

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
    try requireWritableDemo()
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
    try requireWritableDemo()
    app.launchArguments += ["-VisorOpen", "visor://chat/TEST-431"]
    app.launchEnvironment["VisorDraft"] = "/btw Give me three takes on the chamber cards for phones."
    app.launch()

    let send = app.buttons["Send"]

    XCTAssertTrue(send.waitForExistence(timeout: 60))
    send.tap()

    let card = app.buttons["Open Chamber cards: three takes"].firstMatch

    XCTAssertTrue(card.waitForExistence(timeout: 30), "The side chat showed no artifact card")
    card.tap()
    XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 15), "The artifact opened no page")
    XCTAssertFalse(app.staticTexts["Can't show the artifact"].waitForExistence(timeout: 5))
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
    try requireWritableDemo()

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
    try requireWritableDemo()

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
    try requireWritableDemo()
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
  func testLongTranscriptDraws() throws {
    try requireWritableDemo()

    let questions = ["Can you summarise where this stands?", "And what is left after that?", "When can it ship?"]

    for (index, question) in questions.enumerated() {
      visit("visor://chat/TEST-428")

      let compose = app.buttons["composer-field"].firstMatch

      XCTAssertTrue(compose.waitForExistence(timeout: 15))
      shot("long-transcript-\(index)")
      compose.tap()
      app.typeText(question)
      app.buttons["Send"].firstMatch.tap()

      let reply = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Noted: \"\(question)"))

      XCTAssertTrue(reply.firstMatch.waitForExistence(timeout: 20))
      visit("visor://chat/TEST-428")
      // Asking the app for an element redraws the rows, so nothing can be waited on before the pixels
      // are taken: the transcript gets a fixed while to open.
      sleep(6)
      shot("long-transcript-\(index)-opened")

      let screen = XCUIScreen.main.screenshot().image

      XCTAssertTrue(reply.firstMatch.waitForExistence(timeout: 5))

      let top = app.navigationBars.firstMatch.frame.maxY

      XCTAssertTrue(drawsSomething(screen, in: CGRect(x: 0, y: top + 8, width: app.frame.width, height: 300)))
    }
  }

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
}
