import XCTest

/// Switches and bars pinned over a scrolling screen stay put as it scrolls, with what scrolls under
/// them blurred away, and the large title above one stays crisp. A screenshot of each kind, at rest
/// and scrolled, in the dark theme and a light one.
final class PinnedBarsTests: DemoTestCase {
  private let themes: [(name: String, arguments: [String])] = [
    ("dark", ["-iconFollowsTheme", "<false/>"]),
    ("light", ["-themeOverride", "github-light", "-iconFollowsTheme", "<false/>"]),
  ]

  // The bar still takes a tap where it was drawn, once the list scrolled under it. A `title` is
  // a large one, which has to read at rest, not under the bar's blur.
  private func scrolledUnder(_ bar: XCUIElement, _ name: String, title: String? = nil) {
    XCTAssertTrue(bar.waitForExistence(timeout: 20), "\(name) has no bar")

    shot("title-blur-\(name)-rest")

    if let title { XCTAssertTrue(readsAtRest(title, above: bar), "\(name)'s title \(title) is blurred or hidden") }

    app.swipeUp(velocity: .slow)
    shot("title-blur-\(name)-scrolled")
    XCTAssertTrue(bar.frame.minY > 0 && bar.frame.maxY < app.frame.maxY, "\(name)'s bar scrolled away")
  }

  // Whether the large title is on screen above the bar and drawn with sharp edges, which blurred
  // glyphs, though still in the accessibility tree, aren't.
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

      // The panel opens on the tab it showed last, which the other theme's pass left on History.
      let tabs = app.segmentedControls["conversation-panel-tab"]

      XCTAssertTrue(tabs.waitForExistence(timeout: 15))
      tabs.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Changes'")).firstMatch.tap()
      XCTAssertTrue(app.staticTexts["editor-ready"].waitForExistence(timeout: 60))

      scrolledUnder(tabs, "chat-git-\(theme)")

      // The history, a long list, scrolled well under the switch.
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
      scrolledUnder(app.segmentedControls.firstMatch, "work-\(theme)", title: "Work")
    }
  }

  func testServers() {
    eachTheme { arguments, theme in
      visit("visor://servers", arguments)

      // A server's page, whose switch picks the range its charts cover.
      let server = app.collectionViews.cells.firstMatch

      XCTAssertTrue(server.waitForExistence(timeout: 20))
      server.tap()
      XCTAssertTrue(waitUntil { self.app.navigationBars.firstMatch.identifier != "Servers" })
      scrolledUnder(
        app.segmentedControls.firstMatch, "servers-\(theme)", title: app.navigationBars.firstMatch.identifier)
    }
  }

  func testGitHub() {
    eachTheme { arguments, theme in
      visit("visor://github", arguments)
      XCTAssertTrue(app.navigationBars["GitHub"].waitForExistence(timeout: 15))

      let reviews = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Reviews'")).firstMatch

      scrolledUnder(reviews, "github-\(theme)", title: "GitHub")
      reviews.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
      XCTAssertTrue(waitUntil(reviews, "isSelected == true"), "The tabs don't take a tap over the list")
    }
  }
}
