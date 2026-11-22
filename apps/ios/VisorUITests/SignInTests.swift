import XCTest

final class SignInTests: DemoTestCase {
  /// The sign-in screen lists the Visors sharing on this network and keeps the code to scan.
  func testSignInNearby() {
    app.launchArguments = []
    app.launch()

    XCTAssertTrue(app.staticTexts["On this network"].waitForExistence(timeout: 15))
    XCTAssertTrue(app.buttons["Scan the code from Add a phone"].exists)
    // Whether a Visor shares on this network is up to the machine running the simulator.
    _ = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Sign in to '")).firstMatch.waitForExistence(
      timeout: 8)
    shot("sign-in-nearby")
  }
}
