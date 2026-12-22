import Foundation
import Testing

@testable import Visor

@MainActor
struct GlassLevelTests {
  private let defaults: UserDefaults

  init() throws { defaults = try #require(UserDefaults(suiteName: UUID().uuidString)) }

  @Test(arguments: GlassLevel.allCases)
  func reduceTransparencyDrawsSolid(_ level: GlassLevel) {
    #expect(level.drawn(plain: true) == .solid)
    #expect(level.drawn(plain: false) == level)
  }

  @Test func startsRegularAndKeepsTheChoice() {
    #expect(GlassLook(defaults: defaults).level == .regular)

    GlassLook(defaults: defaults).level = .clear

    #expect(GlassLook(defaults: defaults).level == .clear)
  }

  @Test func readsAnUnknownLevelAsRegular() {
    defaults.set("frosted", forKey: "windowGlass")

    #expect(GlassLook(defaults: defaults).level == .regular)
  }
}
