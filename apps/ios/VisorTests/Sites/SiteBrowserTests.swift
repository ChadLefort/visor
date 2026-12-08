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
    let previous = UserDefaults.standard.object(forKey: AppPreferences.siteLayout)
    defer {
      if let previous {
        UserDefaults.standard.set(previous, forKey: AppPreferences.siteLayout)
      } else {
        UserDefaults.standard.removeObject(forKey: AppPreferences.siteLayout)
      }
    }

    UserDefaults.standard.removeObject(forKey: AppPreferences.siteLayout)
    #expect(SiteLayout.remembered == .phone)

    SiteLayout.remembered = .desktop
    #expect(SiteLayout.remembered == .desktop)
    #expect(UserDefaults.standard.string(forKey: AppPreferences.siteLayout) == "desktop")

    SiteLayout.remembered = .phone
    #expect(SiteLayout.remembered == .phone)

    UserDefaults.standard.set("unknown", forKey: AppPreferences.siteLayout)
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

private final class RecordingWebView: WKWebView {
  var pageURL: URL?
  private(set) var reloads = 0

  override var url: URL? { pageURL }

  @discardableResult
  override func reload() -> WKNavigation? {
    reloads += 1

    return nil
  }
}
