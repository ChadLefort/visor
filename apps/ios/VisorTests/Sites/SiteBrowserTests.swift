import CoreGraphics
import Foundation
import Testing
import VisorKit
import WebKit

@testable import Visor

@MainActor
@Suite(.serialized)
struct SiteBrowserTests {
  @Test func contentModeMatchesThePickedLayout() {
    #expect(SiteLayout.phone.contentMode == .mobile)
    #expect(SiteLayout.desktop.contentMode == .desktop)
  }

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
    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [ListedSites.self]

    let server = Server(origin: try #require(URL(string: "https://sites.example.test")))
    let client = VisorClient(server: server, cookie: nil, configuration: configuration)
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

private nonisolated final class ListedSites: URLProtocol, @unchecked Sendable {
  private static let list =
    #"{"sites":[{"id":"shop","title":"Shop","address":"https://shop.example.test/","localUrl":"http://localhost:5173","running":true}]}"#

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    guard let url = request.url,
      let response = HTTPURLResponse(
        url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])
    else { return }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(Self.list.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}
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
