import Foundation
import Testing

@testable import VisorKit

private struct Button: BarItem {
  let id: String
  var slots = 1
  var isExtension = false
}

struct BarChoicesTests {
  private let items = [
    Button(id: "picker", slots: 2), Button(id: "bitwarden", isExtension: true),
    Button(id: "react", isExtension: true), Button(id: "tools"),
  ]

  @Test func everythingShowsInItsStandardOrder() {
    let (shown, rest) = BarChoices().fit(items, slots: 5)

    #expect(shown.map(\.id) == ["picker", "bitwarden", "react", "tools"])
    #expect(rest.isEmpty)
  }

  @Test func aHiddenExtensionLeavesASlotForTheExtensionsMenu() {
    var choices = BarChoices()
    choices.turn("react", on: false)

    #expect(choices.fit(items, slots: 5).shown.map(\.id) == ["picker", "bitwarden", "tools"])
    #expect(choices.fit(items, slots: 4).shown.map(\.id) == ["picker", "bitwarden"])
    #expect(choices.fit(items, slots: 4).rest.map(\.id) == ["react", "tools"])
  }

  @Test func aHiddenButtonNeedsNoExtensionsMenu() {
    var choices = BarChoices()
    choices.turn("tools", on: false)

    #expect(choices.fit(items, slots: 4).shown.map(\.id) == ["picker", "bitwarden", "react"])
  }

  @Test func aNarrowBarKeepsWhatFitsFirst() {
    #expect(BarChoices().fit(items, slots: 3).shown.map(\.id) == ["picker"])
    #expect(BarChoices().fit(items, slots: 0).shown.isEmpty)
  }

  @Test func aNewExtensionComesAfterTheOrderYouMade() {
    var choices = BarChoices()
    choices.arrange(["tools", "bitwarden", "picker"])

    #expect(choices.arranged(items).map(\.id) == ["tools", "bitwarden", "picker", "react"])
  }

  @Test func choicesSurviveARestart() throws {
    var choices = BarChoices()
    choices.arrange(["tools", "picker"])
    choices.turn("react", on: false)

    #expect(try JSONDecoder().decode(BarChoices.self, from: JSONEncoder().encode(choices)) == choices)
  }
}
