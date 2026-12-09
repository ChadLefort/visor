import XCTest

final class PinnedBarsTests: DemoTestCase {
  private func scrolledUnder(_ bar: XCUIElement, _ name: String, title: String) {
    XCTAssertTrue(bar.waitForExistence(timeout: 20), "\(name) has no bar")

    shot("title-blur-\(name)-rest")

    XCTAssertTrue(readsAtRest(title, above: bar), "\(name)'s title \(title) is blurred or hidden")

    app.swipeUp(velocity: .slow)
    shot("title-blur-\(name)-scrolled")
    XCTAssertTrue(bar.frame.minY > 0 && bar.frame.maxY < app.frame.maxY, "\(name)'s bar scrolled away")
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

  func testWork() {
    visit("visor://work")
    scrolledUnder(app.segmentedControls.firstMatch, "work", title: "Work")

    visit("visor://servers")
    XCTAssertTrue(labelled("Loading servers").waitForNonExistence(timeout: 15))

    let system = app.buttons.matching(
      NSPredicate(format: "label BEGINSWITH 'atlas' AND NOT (label BEGINSWITH \"atlas's\")")
    ).firstMatch
    let detail = app.navigationBars.matching(NSPredicate(format: "identifier BEGINSWITH 'atlas'")).firstMatch

    XCTAssertTrue(system.waitForExistence(timeout: 10))
    system.tap()
    XCTAssertTrue(detail.waitForExistence(timeout: 5))
    XCTAssertTrue(labelled("Loading ").waitForNonExistence(timeout: 15))
    scrolledUnder(app.segmentedControls.firstMatch, "servers", title: detail.identifier)

    let day = app.buttons["24h"].firstMatch

    day.tap()
    XCTAssertTrue(waitUntil(day, "isSelected == true"), "The server's range doesn't take a tap")
  }
}
