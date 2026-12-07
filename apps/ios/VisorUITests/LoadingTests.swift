import XCTest

final class LoadingTests: DemoTestCase {
  func testLoadingGhosts() throws {
    app.launchArguments += ["-VisorHold", "600", "-VisorHoldLaunch", "YES"]
    app.launch()
    XCTAssertTrue(labelled("Connecting to").waitForExistence(timeout: 15))
    shot("loading-launch")

    // oxlint-disable-next-line visor/comments
    // The calendar's ghost is in month's agenda, and a test before may have left week, which the simulator keeps.
    visit("visor://home", ["-VisorHold", "600", "-calendarScope", "month"])
    XCTAssertTrue(labelled("Loading what needs you").waitForExistence(timeout: 15), "home shows no ghost")
    shot("loading-home")

    // oxlint-disable-next-line visor/comments
    // Held requests never answer, so every screen this launch opens stays a ghost. Home has the Needs you and todos
    // ghosts too, so those open over Chats and must be the ones on screen.
    for (screen, ghost) in [
      ("chats", "Loading chats"), ("needs", "Loading what needs you"), ("todos", "Loading todos"),
      ("calendar", "Loading the calendar"), ("work", "Loading the board"), ("servers", "Loading servers"),
      ("terminals", "Loading Rex's terminals"), ("chat/TEST-428", "Loading the conversation"),
    ] {
      app.open(try XCTUnwrap(URL(string: "visor://\(screen)")))
      XCTAssertTrue(hittable(labelled(ghost), timeout: 15), "\(screen) shows no ghost")
      shot("loading-\(screen.replacingOccurrences(of: "/", with: "-"))")
    }

    app.open(try XCTUnwrap(URL(string: "visor://settings")))

    let persona = app.staticTexts["Persona"].firstMatch

    for _ in 0..<3 where !(persona.exists && persona.isHittable) { app.swipeUp() }

    XCTAssertTrue(persona.waitForExistence(timeout: 5))
    persona.tap()
    XCTAssertTrue(labelled("Loading the persona").waitForExistence(timeout: 5), "Persona shows no ghost")
    shot("loading-persona")
  }
}
