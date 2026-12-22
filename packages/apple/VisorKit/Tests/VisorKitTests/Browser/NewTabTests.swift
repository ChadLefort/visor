import Foundation
import Testing

@testable import VisorKit

struct NewTabTests {
  private struct Cases: Decodable {
    struct Sections: Decodable {
      let name: String
      let saved: [JSONValue]?
      let sections: [NewTab.Section]
    }
    struct Favorites: Decodable {
      let name: String
      let saved: [JSONValue]?
      let favorites: [Favorite]
    }
    struct Toggle: Decodable {
      let name: String
      let favorites: [Favorite]
      let page: Favorite
      let result: [Favorite]?
    }
    struct Content: Decodable {
      let favorites, recents: [Favorite]
      let sites: [Site]
    }
    struct Page: Decodable {
      let name: String
      let sections: [NewTab.Section]
      let query: String
      let sites: [Site]?
      let without: String?
      let page: NewTabPage
    }

    struct Return: Decodable {
      struct Result: Decodable { let url, says: String }

      let name, query, engine: String
      let first: NewTabPage.Item?
      let result: Result?
    }

    let sections: [Sections]
    let favorites: [Favorites]
    let toggles: [Toggle]
    let content: Content
    let pages: [Page]
    let returns: [Return]
  }

  private let cases: Cases

  init() throws {
    cases = try sharedFixture("packages/shared/src/browser/new-tab.fixtures.json", as: Cases.self)
  }

  @Test func savedSectionsKeepTheirOrderAndAreAllThere() {
    for each in cases.sections { #expect(NewTab.sections(each.saved) == each.sections, "\(each.name)") }
  }

  @Test func savedFavoritesAreTheOnesThatOpen() {
    for each in cases.favorites { #expect(Favorite.saved(each.saved) == each.favorites, "\(each.name)") }
  }

  @Test func theStarAddsAPageOrTakesItOut() {
    for each in cases.toggles {
      #expect(Favorite.toggled(each.favorites, each.page) == each.result, "\(each.name)")
    }

    let full = (0..<Favorite.most).map { Favorite(url: "https://aperture.test/\($0)", title: "") }

    #expect(Favorite.toggled(full, Favorite(url: "https://aperture.test/new", title: "New")) == nil)
    #expect(Favorite.toggled(full, full[3])?.count == Favorite.most - 1)
  }

  @Test func returnOpensOrSearches() {
    for each in cases.returns {
      let result = NewTabReturn(each.query, first: each.first, engine: .saved(each.engine))

      #expect(result?.url.absoluteString == each.result?.url, "\(each.name)")
      #expect(result?.says == each.result?.says, "\(each.name)")
    }
  }

  @Test func thePageDrawsWhatTheWebDraws() {
    for each in cases.pages {
      let page = NewTabPage(
        .init(
          sections: each.sections, favorites: cases.content.favorites,
          sites: each.without == nil ? each.sites ?? cases.content.sites : nil,
          recents: cases.content.recents.map { .init(url: $0.url, title: $0.title, icon: $0.icon) },
          query: each.query))

      #expect(page == each.page, "\(each.name)")
    }
  }
}
