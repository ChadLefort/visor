import CryptoKit
import Foundation
import Testing

@testable import VisorKit

@Test func readsTheSitesTheServerSends() throws {
  let list = try sharedFixture("packages/shared/src/sites/sites.fixtures.json", as: SiteList.self)

  #expect(list.sites.contains { $0.running && $0.address != nil })
  #expect(list.sites.contains { !$0.running && $0.address == nil && $0.owner != nil })
  #expect(list.sites.contains { $0.owner?.service == "web" })
  #expect(list.origins["http://127.0.0.1:5173"] == "https://visor-studio.local:5173")
  #expect(list.apis.contains("api.proj-12.shop.localhost"))
}

@Test func recentsLeaveOutWhatVisorNowKnowsAsAnAPI() throws {
  let list = try sharedFixture("packages/shared/src/sites/sites.fixtures.json", as: SiteList.self)
  let api = Site(
    id: "api.proj-12.shop.localhost", title: "", address: nil, localUrl: "http://api.proj-12.shop.localhost/",
    running: false)
  let docs = Site(
    id: "localhost-4400", title: "", address: nil, localUrl: "http://localhost:4400/", running: false)

  let stopped = list.stopped(recents: [api, docs])

  #expect(!stopped.map(\.id).contains(api.id))
  #expect(stopped.first?.id == docs.id)
  #expect(docs.shownTitle == "localhost")
  #expect(docs.titled("Aperture docs").shownTitle == "Aperture docs")
}

@Test func trustsTheVisorCAForTheHostsItMirrorsSitesAtAndNoOthers() throws {
  let list = try sharedFixture("packages/shared/src/sites/sites.fixtures.json", as: SiteList.self)

  #expect(list.mirrorHosts.contains("visor-studio.local"))
  #expect(!list.mirrorHosts.contains("web.proj-12.shop.localhost"))
  #expect(!list.mirrorHosts.contains("localhost"))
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

extension StubbedNetworkTests {
  @Test(arguments: [
    ("http://localhost:3141", "http://localhost:5173/cart", "http://localhost:5173/cart"),
    ("https://visor-mac.local:3141", "http://localhost:5173/cart", "https://visor-mac.local:5173/cart?ticket=fresh"),
    ("https://visor-mac.local:3141", "http://localhost:4000/", "http://localhost:4000/"),
  ])
  func localhostInATerminalIsTheComputerItRunsOn(_ visor: String, _ link: String, _ opened: String) async throws {
    let address = "https://visor-mac.local:5173/?ticket=fresh"

    StubProtocol.handler = nil
    StubProtocol.answer = (
      200, [:],
      #"{"sites":[{"id":"localhost-5173","title":"Bookshop","address":"\#(address)","localUrl":"http://localhost:5173/","running":true}]}"#
    )

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: visor))), cookie: nil, configuration: stubConfiguration())

    #expect(
      await SitesService.reachable(try #require(URL(string: link)), from: client).absoluteString == opened)
  }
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
  try withFreshRecents { recents, _ in
    let sites = (0..<(SiteRecents.limit + 2)).compactMap { Site.typed("site\($0).example.com") }

    for site in sites { recents.remember(site, as: .app) }

    recents.remember(sites[5], as: .app)

    let kept = recents.load().apps

    #expect(kept.count == SiteRecents.limit)
    #expect(kept.first == sites[5])
    #expect(kept.filter { $0 == sites[5] }.count == 1)
    #expect(kept[1] == sites.last)
    #expect(!kept.contains(sites[0]))
  }
}

private func withFreshRecents(_ body: (SiteRecents, UserDefaults) throws -> Void) throws {
  let suite = "sites-\(UUID().uuidString)"
  let defaults = try #require(UserDefaults(suiteName: suite))
  defer { defaults.removePersistentDomain(forName: suite) }

  try body(SiteRecents(defaults: defaults, key: "recents"), defaults)
}

private struct SiteRules: Decodable {
  struct Id: Decodable { let address, id: String }
  struct VisorPage: Decodable {
    let title, address: String
    let visor: Bool
  }

  let ids: [Id]
  let visorPages: [VisorPage]
}

// The server reads the same cases in packages/shared/src/sites/sites.test.ts.
@Test func knowsASiteByItsAddressAndAnotherVisorByItsPageAsTheServerDoes() throws {
  let rules = try sharedFixture("packages/shared/src/sites/site-rules.fixtures.json", as: SiteRules.self)

  for rule in rules.ids { #expect(Site.id(of: rule.address) == rule.id, "\(rule.address)") }

  for page in rules.visorPages {
    let site = Site(id: page.address, title: page.title, address: nil, localUrl: page.address, running: false)

    #expect(site.isVisor == page.visor, "\(page.title) at \(page.address)")
  }
}

private let savedBeforeKinds = #"""
  [
    {"id":"http://api.proj-12.shop.localhost/","title":"api.proj-12.shop.localhost","address":"http://api.proj-12.shop.localhost/","localUrl":"http://api.proj-12.shop.localhost/","running":false},
    {"id":"http://localhost:3332/","title":"Visor","address":"http://localhost:3332/","localUrl":"http://localhost:3332/","running":false},
    {"id":"http://192.168.1.20:3322/","title":"Visor","address":"http://192.168.1.20:3322/","localUrl":"http://192.168.1.20:3322/","running":false},
    {"id":"localhost-4400","title":"Aperture docs","localUrl":"http://localhost:4400/","running":false},
    {"id":"https://visor.example.com/","title":"Visor","address":"https://visor.example.com/","localUrl":"https://visor.example.com/","running":false}
  ]
  """#

@Test func recentsSavedBeforeKindsListUntilVisorSaysWhatTheyAre() throws {
  try withFreshRecents { recents, defaults in
    let list = try sharedFixture("packages/shared/src/sites/sites.fixtures.json", as: SiteList.self)

    defaults.set(Data(savedBeforeKinds.utf8), forKey: "recents")

    #expect(recents.load().count == 5)
    #expect(
      recents.load().apps.map(\.id) == [
        "http://api.proj-12.shop.localhost/", "localhost-4400", "https://visor.example.com/",
      ])

    let shown = recents.classify(with: list).apps.map(\.id)

    #expect(shown == ["localhost-4400", "https://visor.example.com/"])
    #expect(recents.load().apps.map(\.id) == shown)
  }
}

@Test func anAPIOrAnotherVisorStaysHiddenOnceKnownEvenWhenVisorForgetsIt() throws {
  try withFreshRecents { recents, _ in
    let list = try sharedFixture("packages/shared/src/sites/sites.fixtures.json", as: SiteList.self)
    let forgotten = try JSONDecoder().decode(SiteList.self, from: Data(#"{"sites":[]}"#.utf8))
    let api = try #require(Site.typed("http://api.proj-9.shop.localhost/orders"))
    let demo = try #require(Site.typed("localhost:3332")).titled("Visor")

    #expect(SiteKind.of(api, in: list) == .api)
    #expect(SiteKind.of(api, in: nil) == nil)
    #expect(SiteKind.of(demo, in: nil) == .visor)

    recents.remember(api, as: SiteKind.of(api, in: list))
    recents.remember(demo, as: SiteKind.of(demo, in: nil))
    recents.classify(with: forgotten)
    recents.remember(api, as: SiteKind.of(api, in: forgotten))

    #expect(recents.load().apps.isEmpty)
    #expect(recents.load().map(\.kind) == [.api, .visor])
  }
}

@Test func aSiteOpenedBeforeVisorAnswersListsAndIsKnownOnceItDoes() throws {
  try withFreshRecents { recents, _ in
    let list = try sharedFixture("packages/shared/src/sites/sites.fixtures.json", as: SiteList.self)
    let docs = try #require(Site.typed("localhost:4400"))
    let qa = try #require(Site.typed("qa.example.com"))

    #expect(SiteKind.of(qa, in: nil) == .app)
    #expect(SiteKind.of(docs, in: nil) == nil)

    recents.remember(qa, as: SiteKind.of(qa, in: nil))
    recents.remember(docs, as: SiteKind.of(docs, in: nil))
    #expect(recents.load().apps == [docs, qa])

    recents.classify(with: list)
    recents.remember(docs.titled("Aperture docs"), as: nil)

    #expect(recents.load().map(\.kind) == [.app, .app])
    #expect(recents.load().apps.map(\.shownTitle) == ["Aperture docs", "qa.example.com"])
  }
}

@Test func forgetsOneRecentOrAll() throws {
  try withFreshRecents { recents, _ in
    let sites = ["a.example.com", "b.example.com"].compactMap(Site.typed)

    for site in sites { recents.remember(site, as: .app) }

    #expect(recents.forget(sites[1].id).apps == [sites[0]])

    recents.forget()

    #expect(recents.load().isEmpty)
  }
}

@Test func onlyADevServersPageIsAMirroredOne() throws {
  let shop = Site(
    id: "localhost-5173", title: "Shop", address: URL(string: "https://visor-mac.local:50412/"),
    localUrl: "http://localhost:5173/", running: true)
  let typed = try #require(Site.typed("qa.example.com"))

  #expect(shop.mirrors(try #require(URL(string: "https://visor-mac.local:50412/board"))))
  #expect(!shop.mirrors(try #require(URL(string: "https://qa.example.com/"))))
  #expect(!typed.mirrors(try #require(URL(string: "https://qa.example.com/login"))))
}
