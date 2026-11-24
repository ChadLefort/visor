import XCTest

final class PinnedBarsTests: DemoTestCase {
  private let themes: [(name: String, arguments: [String])] = [
    ("dark", ["-iconFollowsTheme", "<false/>"]),
    ("light", ["-themeOverride", "github-light", "-iconFollowsTheme", "<false/>"]),
  ]

  private func scrolledUnder(_ bar: XCUIElement, _ name: String, title: String? = nil) {
    XCTAssertTrue(bar.waitForExistence(timeout: 20), "\(name) has no bar")

    shot("title-blur-\(name)-rest")

    if let title { XCTAssertTrue(readsAtRest(title, above: bar), "\(name)'s title \(title) is blurred or hidden") }

    app.swipeUp(velocity: .slow)
    shot("title-blur-\(name)-scrolled")
    XCTAssertTrue(bar.frame.minY > 0 && bar.frame.maxY < app.frame.maxY, "\(name)'s bar scrolled away")
  }

  /// A switch that's a large-title list's first row: the title reads above it at rest, and it moves up
  /// with the list rather than staying pinned.
  private func movesWithList(_ bar: XCUIElement, _ name: String, title: String) {
    XCTAssertTrue(bar.waitForExistence(timeout: 20), "\(name) has no switch")
    shot("title-blur-\(name)-rest")
    XCTAssertTrue(readsAtRest(title, above: bar), "\(name)'s title \(title) is blurred or hidden")

    // From the top, since a tab that shortens the list can leave it part scrolled.
    app.swipeDown(velocity: .slow)

    let rest = settled(bar)

    app.swipeUp(velocity: .slow)
    shot("title-blur-\(name)-scrolled")
    // A short list springs back after the swipe, a fraction of a point either way.
    XCTAssertTrue(
      !bar.exists || bar.frame.minY <= rest + 1, "\(name)'s switch moved down from \(rest) to \(bar.frame.minY)")
  }

  /// Where an element sits once it stops moving, as after a tab's tap settles the screen.
  private func settled(_ element: XCUIElement) -> CGFloat {
    var last = element.frame.minY

    _ = waitUntil {
      let now = element.frame.minY
      defer { last = now }

      return now == last
    }

    return last
  }

  private func readsAtRest(_ title: String, above bar: XCUIElement) -> Bool {
    let text = app.navigationBars[title].staticTexts[title]

    guard hittable(text), text.frame.maxY <= bar.frame.minY else { return false }

    return hasSharpEdges(XCUIScreen.main.screenshot().image, in: text.frame)
  }

  private func hasSharpEdges(_ screen: UIImage, in area: CGRect) -> Bool {
    let scale = screen.scale

    guard
      let cropped = screen.cgImage?.cropping(
        to: CGRect(x: area.minX * scale, y: area.minY * scale, width: area.width * scale, height: area.height * scale)),
      let context = CGContext(
        data: nil, width: cropped.width, height: cropped.height, bitsPerComponent: 8, bytesPerRow: cropped.width * 4,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
      let pixels = context.data?.assumingMemoryBound(to: UInt8.self)
    else { return false }

    context.draw(cropped, in: CGRect(x: 0, y: 0, width: cropped.width, height: cropped.height))

    let green = (0..<cropped.width * cropped.height).map { Int(pixels[$0 * 4 + 1]) }

    guard let darkest = green.min(), let lightest = green.max(), lightest - darkest >= 64 else { return false }

    // Glyphs drawn crisp go most of the way from the text to the background between neighbouring
    // pixels, along every stem; blurred ones take many pixels to. Measured against the crop's own
    // range, so a dim theme and a light one ask the same.
    let steep = (lightest - darkest) * 6 / 10
    let edges = (0..<cropped.height).reduce(0) { count, row in
      count
        + (1..<cropped.width).count {
          abs(green[row * cropped.width + $0] - green[row * cropped.width + $0 - 1]) >= steep
        }
    }

    return edges >= 8
  }

  private func eachTheme(_ body: (_ arguments: [String], _ name: String) -> Void) {
    for theme in themes { body(theme.arguments, theme.name) }
  }

  func testCodeHistory() {
    eachTheme { arguments, theme in
      visit("visor://code", arguments)

      let folder = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-431'")).firstMatch

      XCTAssertTrue(folder.waitForExistence(timeout: 15))
      folder.tap()

      let modes = app.segmentedControls["git-mode"]

      XCTAssertTrue(modes.waitForExistence(timeout: 10))
      modes.buttons.matching(NSPredicate(format: "label BEGINSWITH 'History'")).firstMatch.tap()
      XCTAssertTrue(
        app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'")).firstMatch.waitForExistence(
          timeout: 15))
      scrolledUnder(modes, "code-history-\(theme)")
    }
  }

  func testChatGit() {
    eachTheme { arguments, theme in
      visit("visor://chat/TEST-431", arguments)

      let git = app.buttons["Git"].firstMatch

      XCTAssertTrue(git.waitForExistence(timeout: 15))
      git.tap()

      let tabs = app.segmentedControls["conversation-panel-tab"]

      XCTAssertTrue(tabs.waitForExistence(timeout: 15))
      tabs.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Changes'")).firstMatch.tap()
      XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60))

      scrolledUnder(tabs, "chat-git-\(theme)")

      tabs.buttons["History"].tap()
      XCTAssertTrue(
        app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'commit:'")).firstMatch.waitForExistence(
          timeout: 15))
      scrolledUnder(tabs, "chat-history-\(theme)")
    }
  }

  func testBrowserBar() {
    eachTheme { arguments, theme in
      visit("visor://browser", arguments)

      let site = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Enrichment Center'")).firstMatch

      XCTAssertTrue(site.waitForExistence(timeout: 20))
      site.tap()
      XCTAssertTrue(app.webViews.buttons["Log on"].waitForExistence(timeout: 15))
      scrolledUnder(
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Address'")).firstMatch, "browser-\(theme)")
    }
  }

  func testWork() {
    eachTheme { arguments, theme in
      visit("visor://work", arguments)
      movesWithList(app.segmentedControls.firstMatch, "work-\(theme)", title: "Work")
    }
  }

  func testServers() {
    eachTheme { arguments, theme in
      visit("visor://servers", arguments)

      let server = app.collectionViews.cells.firstMatch

      XCTAssertTrue(server.waitForExistence(timeout: 20))
      server.tap()
      XCTAssertTrue(waitUntil { self.app.navigationBars.firstMatch.identifier != "Servers" })
      movesWithList(
        app.segmentedControls.firstMatch, "servers-\(theme)", title: app.navigationBars.firstMatch.identifier)
    }
  }

  func testGitHub() {
    eachTheme { arguments, theme in
      visit("visor://github", arguments)
      XCTAssertTrue(app.navigationBars["GitHub"].waitForExistence(timeout: 15))

      let reviews = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Reviews'")).firstMatch

      XCTAssertTrue(reviews.waitForExistence(timeout: 20))
      reviews.tap()
      XCTAssertTrue(waitUntil(reviews, "isSelected == true"), "The tabs don't take a tap")
      movesWithList(reviews, "github-\(theme)", title: "GitHub")
    }
  }
}
