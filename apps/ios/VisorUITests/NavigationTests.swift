import XCTest

final class NavigationTests: DemoTestCase {
  func testNavigation() throws {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    XCTAssertFalse(app.buttons["composer-field"].exists)

    let mascot = app.buttons["mascot-button"]

    XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == 'Visor'")).count, 0)
    XCTAssertEqual(mascot.label, "Ask Visor")

    for tab in ["Chats", "Work", "Terminal"] {
      app.tabBars.buttons[tab].tap()
      XCTAssertTrue(waitUntil(app.tabBars.buttons[tab], "isSelected == true"))
      XCTAssertTrue(mascot.isHittable)
    }

    mascot.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["Send"].exists)
    XCTAssertTrue(app.tabBars.buttons["Terminal"].isSelected)
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
      .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6)))
    XCTAssertTrue(app.buttons["Send"].waitForNonExistence(timeout: 5))

    app.tabBars.buttons["Home"].tap()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))

    mascot.press(forDuration: 1.5)
    XCTAssertTrue(app.buttons["Close"].waitForExistence(timeout: 5))
    app.buttons["Close"].tap()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.tabBars.buttons["Home"].isSelected)

    let usage = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Usage'")).firstMatch

    XCTAssertTrue(hittable(usage))
    usage.tap()
    XCTAssertTrue(app.navigationBars["Account limits"].waitForExistence(timeout: 5))

    let refreshUsage = app.buttons["Refresh usage"]

    XCTAssertTrue(hittable(refreshUsage))
    refreshUsage.tap()
    XCTAssertTrue(waitUntil(refreshUsage, "isEnabled == true", timeout: 15), "Refreshing usage never finished")
    XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label ==[c] 'Anthropic'")).firstMatch.exists)
    XCTAssertFalse(app.alerts["Something went wrong"].exists)
    app.buttons["Open Usage"].tap()
    XCTAssertTrue(app.navigationBars["Account limits"].waitForNonExistence(timeout: 5))
    XCTAssertTrue(app.navigationBars["Usage"].waitForExistence(timeout: 5))
    app.navigationBars.buttons.firstMatch.tap()

    app.buttons["Sidebar"].firstMatch.tap()
    XCTAssertTrue(hittable(app.buttons["place-todos"]))
    app.buttons["place-todos"].tap()
    XCTAssertTrue(app.navigationBars["Todos"].waitForExistence(timeout: 5))

    app.tabBars.buttons["Chats"].tap()
    XCTAssertTrue(app.navigationBars["Chats"].waitForExistence(timeout: 5))
    app.tabBars.buttons["Home"].tap()
    XCTAssertTrue(app.navigationBars["Todos"].waitForExistence(timeout: 5))
    app.navigationBars.buttons.firstMatch.tap()

    opensNewChatFromChatsAndGoTo()
    searchesFromGoTo()
    signsOut()
  }

  func testSolidBars() {
    visit("visor://settings")
    XCTAssertTrue(labelled("Appearance").waitForExistence(timeout: 15))
    labelled("Appearance").tap()
    XCTAssertTrue(reveal(app.buttons["Solid"]))
    app.buttons["Solid"].tap()
    XCTAssertTrue(waitUntil(app.buttons["Solid"], "isSelected == true AND isHittable == true"))
    shot("solid-appearance")

    for page in ["Appearance", "Settings"] {
      XCTAssertTrue(app.navigationBars[page].waitForExistence(timeout: 5))
      app.navigationBars[page].buttons["Back"].tap()
    }

    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))

    app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Usage'")).firstMatch.tap()
    XCTAssertTrue(app.buttons["Open Usage"].waitForExistence(timeout: 5))
    shot("solid-card")
    app.buttons["Open Usage"].tap()
    XCTAssertTrue(app.navigationBars["Usage"].waitForExistence(timeout: 5))
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
      .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)))
    XCTAssertTrue(app.navigationBars["Usage"].waitForNonExistence(timeout: 5), "Swiping back left Usage open")
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))
  }

  private func opensNewChatFromChatsAndGoTo() {
    app.tabBars.buttons["Chats"].tap()
    app.buttons["New chat"].firstMatch.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    XCTAssertTrue(app.tabBars.buttons["Chats"].isSelected)
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap()
    XCTAssertTrue(app.buttons["Send"].waitForNonExistence(timeout: 5))

    pullForGoTo()

    let newChat = app.buttons
      .matching(NSPredicate(format: "label BEGINSWITH 'New chat' AND NOT (label CONTAINS ' in ')")).firstMatch

    XCTAssertTrue(newChat.waitForExistence(timeout: 5))
    newChat.tap()
    XCTAssertTrue(app.buttons["Send"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap()
    XCTAssertTrue(app.buttons["Send"].waitForNonExistence(timeout: 5))

    app.tabBars.buttons["Chats"].tap()
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
      .press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5)))
    XCTAssertTrue(app.buttons["place-todos"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["place-todos"].isHittable)
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    XCTAssertTrue(app.buttons["place-todos"].waitForNonExistence(timeout: 5), "The slide-out didn't close")
    app.tabBars.buttons["Home"].tap()
  }

  private func searchesFromGoTo() {
    pullForGoTo()

    let search = app.searchFields.firstMatch

    XCTAssertTrue(search.waitForExistence(timeout: 5), "Pulling the title down didn't open Go to")
    search.tap()
    search.typeText("login")
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'login'")).firstMatch.waitForExistence(timeout: 5),
      "Searching found nothing about the login")
  }

  private func signsOut() {
    visit("visor://settings")

    let account = app.buttons.matching(NSPredicate(format: "label CONTAINS ', Account'")).firstMatch
    let signOut = app.buttons["Sign out"].firstMatch

    XCTAssertTrue(account.waitForExistence(timeout: 15), "Settings has no account")
    account.tap()
    XCTAssertTrue(signOut.waitForExistence(timeout: 5))
    signOut.tap()
    XCTAssertTrue(app.staticTexts["On this network"].waitForExistence(timeout: 15))
    XCTAssertTrue(app.buttons["Scan the code from Add a phone"].exists)
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Sign in to '")).firstMatch.waitForExistence(
        timeout: 8), "Signing out offered no Visor nearby")
  }
}
