import Foundation
import Testing

@testable import VisorKit

@Test func readsTheSitesTheServerSends() throws {
  let list = try sharedFixture("packages/shared/src/sites.fixtures.json", as: SiteList.self)

  #expect(list.sites.contains { $0.running && $0.address != nil })
  #expect(list.sites.contains { !$0.running && $0.address == nil && $0.owner != nil })
}

@Test func aTypedAddressWithoutASchemeOpensOverHTTPS() throws {
  let site = try #require(Site.typed("  qa.example.com/login?next=%2F \n"))

  #expect(site.address == URL(string: "https://qa.example.com/login?next=%2F"))
  #expect(site.title == "qa.example.com")
}

@Test(arguments: ["", "ftp://files.example.com", "mailto:chell@example.com"])
func refusesWhatIsNotAWebAddress(_ text: String) {
  #expect(Site.typed(text) == nil)
}

@Test func recentsKeepTheNewestFirstOnceEach() throws {
  let defaults = try #require(UserDefaults(suiteName: "sites-\(UUID().uuidString)"))
  let recents = SiteRecents(defaults: defaults, key: "recents")
  let sites = (0..<(SiteRecents.limit + 2)).compactMap { Site.typed("site\($0).example.com") }

  for site in sites { recents.remember(site) }

  recents.remember(sites[5])

  let kept = recents.load()

  #expect(kept.count == SiteRecents.limit)
  #expect(kept.first == sites[5])
  #expect(kept.filter { $0 == sites[5] }.count == 1)
  #expect(kept[1] == sites.last)
  #expect(!kept.contains(sites[0]))
}
