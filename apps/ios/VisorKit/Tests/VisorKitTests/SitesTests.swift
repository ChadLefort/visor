import CryptoKit
import Foundation
import Testing

@testable import VisorKit

@Test func readsTheSitesTheServerSends() throws {
  let list = try sharedFixture("packages/shared/src/sites.fixtures.json", as: SiteList.self)

  #expect(list.sites.contains { $0.running && $0.address != nil })
  #expect(list.sites.contains { !$0.running && $0.address == nil && $0.owner != nil })
  #expect(list.sites.contains { $0.owner?.service == "web" })
  #expect(list.origins["http://127.0.0.1:5173"] == "https://visor-studio.local:5173")
  #expect(list.apis.contains("api.proj-12.shop.localhost"))
}

// An API opened before Visor knew it as one, saved as the list then had it: by its host, untitled.
@Test func recentsLeaveOutWhatVisorNowKnowsAsAnAPI() throws {
  let list = try sharedFixture("packages/shared/src/sites.fixtures.json", as: SiteList.self)
  let api = Site(
    id: "api.proj-12.shop.localhost", title: "", address: nil, localUrl: "http://api.proj-12.shop.localhost/",
    running: false)
  let docs = Site(
    id: "localhost-4400", title: "", address: nil, localUrl: "http://localhost:4400/", running: false)

  let stopped = list.stopped(recents: [api, docs])

  #expect(!stopped.map(\.id).contains(api.id))
  #expect(stopped.first?.id == docs.id)
  // Untitled, a row names it by its host, as the page's title would.
  #expect(docs.shownTitle == "localhost")
  #expect(docs.titled("Aperture docs").shownTitle == "Aperture docs")
}

@Test func readsAnAnswerWithoutOriginsOrAPIsAsNone() throws {
  let list = try JSONDecoder().decode(SiteList.self, from: Data(#"{"sites":[]}"#.utf8))

  #expect(list.origins.isEmpty)
  #expect(list.apis.isEmpty)
}

private let listed = [
  Site(
    id: "localhost-5173", title: "Bookshop", address: URL(string: "https://visor-mac.local:5173/?ticket=fresh"),
    localUrl: "http://localhost:5173/", running: true),
  Site(
    id: "web.proj-12.shop.localhost", title: "Shop", address: URL(string: "https://visor-mac.local:50412/?ticket=t"),
    localUrl: "http://web.proj-12.shop.localhost/", running: true),
  Site(
    id: "api.proj-12.shop.localhost", title: "API", address: nil, localUrl: "http://api.proj-12.shop.localhost/",
    running: false),
]

@Test(arguments: [
  ("http://localhost:5173/orders?page=2#top", "https://visor-mac.local:5173/orders?ticket=fresh&page=2#top"),
  ("http://127.0.0.1:5173/", "https://visor-mac.local:5173/?ticket=fresh"),
  ("https://localhost:5173/cart", "https://visor-mac.local:5173/cart?ticket=fresh"),
  ("https://visor-mac.local:50412/board?ticket=stale", "https://visor-mac.local:50412/board?ticket=t"),
  ("http://web.proj-12.shop.localhost/login", "https://visor-mac.local:50412/login?ticket=t"),
])
func aLinkToAListedSiteOpensAtItsAddressOnThatPage(_ link: String, _ opened: String) throws {
  let url = try #require(URL(string: link))

  #expect(Site.listed(url, in: listed)?.address.absoluteString == opened)
}

@Test(arguments: [
  "http://localhost:5174/", "https://example.com/", "http://api.proj-12.shop.localhost/",
  "https://visor-mac.local:3141/", "https://visor-mac.local/",
])
func aLinkToAnythingElseIsNotASite(_ link: String) throws {
  #expect(Site.listed(try #require(URL(string: link)), in: listed) == nil)
}

@Test func aFailedLoadSaysWhatFailedWhereAndWhetherLocalNetworkIsOff() throws {
  let mirror = URL(string: "https://visor-lab.local:63448/?visor-site-ticket=t")
  let offline = NSError(domain: NSURLErrorDomain, code: NSURLErrorNotConnectedToInternet)
  let lan = SiteLoadFailure(offline, url: mirror)

  #expect(lan.localNetwork)
  #expect(lan.message.contains("Settings › Privacy › Local Network"))
  #expect(lan.message.contains("NSURLErrorDomain -1009, visor-lab.local"))
  #expect(!lan.message.contains("visor-site-ticket"))

  let untrusted = SiteLoadFailure(
    NSError(domain: NSURLErrorDomain, code: NSURLErrorServerCertificateUntrusted), url: mirror)

  #expect(!untrusted.localNetwork)
  #expect(untrusted.message.contains("-1202, visor-lab.local"))
  #expect(!SiteLoadFailure(offline, url: URL(string: "https://example.com/")).localNetwork)
  #expect(SiteLoadFailure(offline, url: URL(string: "http://10.0.1.20:5173/")).localNetwork)
  #expect(
    SiteLoadFailure(timedOutAt: mirror).message == "Couldn't reach visor-lab.local: it didn't answer in 15 seconds.")
}

@Test func takesTheGroupAuthorityOnlyWhenItMatchesItsHash() throws {
  let der = Data("visor group authority".utf8)
  let hash = SHA256.hash(data: der).hex
  let held = try JSONDecoder().decode(
    SharingAuthority.self,
    from: Data(#"{"authority":{"der":"\#(der.base64EncodedString())","sha256":"\#(hash)"}}"#.utf8))
  let forged = try JSONDecoder().decode(
    SharingAuthority.self,
    from: Data(#"{"authority":{"der":"\#(Data("another".utf8).base64EncodedString())","sha256":"\#(hash)"}}"#.utf8))
  let none = try JSONDecoder().decode(SharingAuthority.self, from: Data(#"{"authority":null}"#.utf8))

  #expect(try held.verified() == der)
  #expect(throws: VisorError.self) { try forged.verified() }
  #expect(try none.verified() == nil)
}

@Test(arguments: [
  (
    "https://visor-mac.local:50412/board?visor-site-ticket=t&tab=2#top",
    "http://web.proj-12.shop.localhost/board?tab=2#top"
  ),
  ("https://visor-mac.local:50412/?visor-site-ticket=t", "http://web.proj-12.shop.localhost/"),
  ("https://qa.example.com/login?visor-site-ticket=t&next=%2F", "https://qa.example.com/login?next=%2F"),
])
func aCopiedAddressIsTheSitesOwnWithoutItsTicket(_ page: String, _ copied: String) throws {
  let site = Site(
    id: "web.proj-12.shop.localhost", title: "Shop",
    address: URL(string: "https://visor-mac.local:50412/?visor-site-ticket=fresh"),
    localUrl: "http://web.proj-12.shop.localhost/", running: true)

  #expect(site.shareable(try #require(URL(string: page))).absoluteString == copied)
}

@Test func aSiteGoesByItsServiceBeforeItsTitle() {
  let owner = Site.Owner(key: "PROJ-12", label: "PROJ-12 · Checkout", service: "web")

  #expect(Site(id: "a", title: "Shop", address: nil, localUrl: "", running: true, owner: owner).name == "web")
  #expect(Site(id: "a", title: "Shop", address: nil, localUrl: "", running: true).name == "Shop")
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
