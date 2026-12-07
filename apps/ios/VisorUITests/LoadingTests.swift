import XCTest

final class LoadingTests: DemoTestCase {
  func testLoadingGhosts() {
    app.launchArguments += ["-VisorHold", "600", "-VisorHoldLaunch", "YES"]
    app.launch()
    XCTAssertTrue(labelled("Connecting to").waitForExistence(timeout: 15))
    shot("loading-launch")

    for screen in ["home", "chats", "needs", "todos", "calendar", "work", "servers", "terminals", "chat/TEST-428"] {
      // oxlint-disable-next-line visor/comments
      // The calendar's ghost is in month's agenda, and a test before may have left week, which the simulator keeps.
      visit("visor://\(screen)", ["-VisorHold", "600", "-calendarScope", "month"])
      XCTAssertTrue(labelled("Loading").waitForExistence(timeout: 15), "\(screen) shows no ghost")
      shot("loading-\(screen.replacingOccurrences(of: "/", with: "-"))")
    }

    visit("visor://settings", ["-VisorHold", "600"])

    let persona = app.staticTexts["Persona"].firstMatch

    for _ in 0..<3 where !(persona.exists && persona.isHittable) { app.swipeUp() }

    XCTAssertTrue(persona.waitForExistence(timeout: 5))
    persona.tap()
    XCTAssertTrue(labelled("Loading the persona").waitForExistence(timeout: 5), "Persona shows no ghost")
    shot("loading-persona")
  }
}
