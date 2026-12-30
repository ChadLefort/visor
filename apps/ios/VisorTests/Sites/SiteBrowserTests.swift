import CoreGraphics
import Foundation
import Testing
import VisorKit
import WebKit

@testable import Visor

@MainActor
@Suite(.serialized)
struct SiteBrowserTests {
  @Test func rememberedLayoutDefaultsToPhoneAndPersistsChanges() {
    let previous = UserDefaults.standard.object(forKey: SiteSettings.layout)
    defer {
      if let previous {
        UserDefaults.standard.set(previous, forKey: SiteSettings.layout)
      } else {
        UserDefaults.standard.removeObject(forKey: SiteSettings.layout)
      }
    }

    UserDefaults.standard.removeObject(forKey: SiteSettings.layout)
    #expect(SiteLayout.remembered == .phone)

    SiteLayout.remembered = .desktop
    #expect(SiteLayout.remembered == .desktop)
    #expect(UserDefaults.standard.string(forKey: SiteSettings.layout) == "desktop")

    SiteLayout.remembered = .phone
    #expect(SiteLayout.remembered == .phone)

    UserDefaults.standard.set("unknown", forKey: SiteSettings.layout)
    #expect(SiteLayout.remembered == .phone)
  }

  @Test func changingLayoutReloadsOnlyWhenTheLayoutActuallyChanges() throws {
    let page = try #require(URL(string: "https://example.invalid/board"))
    let configuration = WKWebViewConfiguration()

    configuration.websiteDataStore = .nonPersistent()

    let web = RecordingWebView(frame: .zero, configuration: configuration)

    web.pageURL = page

    let server = Server(origin: try #require(URL(string: "http://fixture.invalid")))
    let client = VisorClient(server: server, cookie: nil, configuration: .ephemeral)
    let browser = SiteBrowser(site: nil, start: nil, layout: .phone)

    browser.attach(web, client: client, linkedHosts: [])
    browser.problem = "Offline"
    browser.notice = "404"

    browser.layout = .phone
    #expect(web.reloads == 0)
    #expect(browser.problem == "Offline")
    #expect(browser.notice == "404")

    browser.layout = .desktop
    #expect(web.reloads == 1)
    #expect(browser.problem == nil)
    #expect(browser.notice == nil)

    browser.layout = .desktop
    #expect(web.reloads == 1)

    browser.layout = .phone
    #expect(web.reloads == 2)
  }
}

extension SiteBrowserTests {
  @Test func aPageKnownOnlyByItsAddressBecomesTheListedSiteItIsOn() async throws {
    let client = try StubVisor.client("https://sites.example.test") { _ in
      (
        200,
        #"{"sites":[{"id":"shop","title":"Shop","address":"https://shop.example.test/","localUrl":"http://localhost:5173","running":true}],"apis":[],"origins":{}}"#
      )
    }
    let page = try #require(Site.typed("https://shop.example.test/orders?page=2"))
    let browser = SiteBrowser(site: page, start: page.address, layout: .phone)
    let web = RecordingWebView(frame: .zero)

    #expect(!browser.placed && browser.site == page)

    browser.attach(web, client: client, linkedHosts: [])

    for _ in 0..<200 where !browser.placed { try await Task.sleep(for: .milliseconds(10)) }

    #expect(browser.placed && browser.site?.id == "shop" && browser.site?.title == "Shop")

    let listed = Site(
      id: "shop", title: "Shop", address: page.address, localUrl: "http://localhost:5173", running: true)

    #expect(SiteBrowser(site: listed, start: listed.address, layout: .phone).placed)
  }
}

private final class RecordingWebView: WKWebView {
  var pageURL: URL?
  private(set) var reloads = 0

  override var url: URL? { pageURL }

  @discardableResult
  override func load(_ request: URLRequest) -> WKNavigation? { nil }

  @discardableResult
  override func reload() -> WKNavigation? {
    reloads += 1

    return nil
  }
}
