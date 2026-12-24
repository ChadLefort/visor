import Foundation
import Testing
import VisorKit
import WebKit

@testable import Visor

@MainActor
struct ArtifactPageTests {
  @Test func aPageThatNeverStartsSaysSo() async throws {
    let page = try Page(patience: .milliseconds(20))

    page.delegate.open(in: page.web)
    await page.settles()

    #expect(page.load.problem != nil)
    #expect(!page.load.shown)
    #expect(page.web.stops == 1)
  }

  @Test func aPageWaitingOnOneOfItsFilesIsShown() async throws {
    let page = try Page(patience: .milliseconds(20))

    page.delegate.open(in: page.web)
    page.delegate.webView(page.web, didCommit: nil)
    await page.settles()

    #expect(page.load.shown)
    #expect(page.load.problem == nil)
    #expect(page.web.stops == 0)
  }

  @Test func aPageThatDiesOpensOnceMoreAndThenSaysSo() throws {
    let page = try Page(patience: .seconds(60))

    page.delegate.open(in: page.web)
    page.delegate.webView(page.web, didFinish: nil)
    #expect(page.load.shown)

    page.delegate.webViewWebContentProcessDidTerminate(page.web)
    #expect(page.web.opened == [page.url, page.url])
    #expect(!page.load.shown)
    #expect(page.load.problem == nil)

    page.delegate.webView(page.web, didFinish: nil)
    page.delegate.webViewWebContentProcessDidTerminate(page.web)
    #expect(page.web.opened.count == 2)
    #expect(!page.load.shown)
    #expect(page.load.problem != nil)
  }
}

@MainActor
private struct Page {
  let url: URL
  let load = PageLoad()
  let web: SilentWebView
  let delegate: ArtifactPageDelegate

  init(patience: Duration) throws {
    let origin = try #require(URL(string: "http://fixture.invalid"))
    let client = VisorClient(server: Server(origin: origin), cookie: nil, configuration: .ephemeral)

    url = try #require(client.address(VisorClient.artifactPath("TEST-1", "board", version: 1)))
    web = SilentWebView(frame: .zero, configuration: WKWebViewConfiguration(pagesIn: .nonPersistent()))
    delegate = ArtifactPageDelegate(url: url, client: client, load: load, patience: patience)
  }

  func settles() async {
    let ends = ContinuousClock.now + .seconds(10)

    while !load.shown, load.problem == nil, ContinuousClock.now < ends {
      try? await Task.sleep(for: .milliseconds(10))
    }
  }
}

private final class SilentWebView: WKWebView {
  private(set) var opened: [URL?] = []
  private(set) var stops = 0

  @discardableResult
  override func load(_ request: URLRequest) -> WKNavigation? {
    opened.append(request.url)

    return nil
  }

  override func stopLoading() { stops += 1 }
}
