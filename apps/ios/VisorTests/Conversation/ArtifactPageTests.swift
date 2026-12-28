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

  @Test func aPageThatDiesAgainMuchLaterOpensAgain() async throws {
    let page = try Page(patience: .milliseconds(20))

    page.delegate.webViewWebContentProcessDidTerminate(page.web)
    page.delegate.webView(page.web, didFinish: nil)
    try await Task.sleep(for: .milliseconds(40))
    page.delegate.webViewWebContentProcessDidTerminate(page.web)

    #expect(page.web.opened.count == 2)
    #expect(page.load.problem == nil)
  }

  @Test func aClickLetsOnlyItsOwnLinkOutAndOnlyForAMoment() throws {
    let page = InlineArtifactPage(url: try address("chart"))
    let clicked = "https://example.test/a|b?q=caf%C3%A9"
    let target = try #require(URL(string: "https://example.test/a%7Cb?q=caf%C3%A9"))
    let other = try #require(URL(string: "https://elsewhere.test"))

    #expect(!page.opens(target))

    page.click(clicked, for: .seconds(60))
    #expect(!page.opens(other))
    #expect(page.opens(target))
    #expect(!page.opens(target))

    page.click(clicked, for: .zero)
    #expect(!page.opens(target))
  }

  @Test func anInlinePageOpensOnceItsRowIsOnScreen() throws {
    let row = try InlineRow("chart")

    #expect(!row.page.isOpen)

    row.show()
    #expect(row.page.isOpen)
  }

  @Test func anInlinePageStartsLowEachTimeItLoads() throws {
    let row = try InlineRow("chart")

    row.show()

    let web = try #require(row.web)
    let delegate = try #require(row.delegate)
    let start = CGFloat(InlineArtifactRules.shared.startHeight)

    #expect(web.frame.height == start)

    delegate.webView(web, didCommit: nil)
    row.page.fit(500, wide: false)
    #expect(web.frame.height == 500)

    delegate.open(in: web)
    row.page.fit(550, wide: false)
    #expect(web.frame.height == start)
    #expect(row.page.shownHeight == 500)
  }

  @Test func anInlinePageThatDiesOffScreenWaitsForItsRow() throws {
    let row = try InlineRow("chart")

    row.show()

    let web = try #require(row.web)
    let delegate = try #require(row.delegate)

    row.host.removeFromSuperview()
    delegate.webViewWebContentProcessDidTerminate(web)

    #expect(!row.page.isOpen)
    #expect(row.page.load.problem == nil)
  }

  @Test func tryingOneFailedPageAgainLeavesTheOthersAlone() throws {
    let pages = InlineArtifactPages()
    let rows = try (1...7).map { try InlineRow("chart-\($0)", in: pages) }

    for row in rows {
      row.show()
      row.delegate?.webView(try #require(row.web), didFail: nil, withError: URLError(.notConnectedToInternet))
      row.host.removeFromSuperview()
      #expect(!row.page.isOpen)
    }

    rows[0].page.close()
    rows[0].show()

    #expect(rows[0].page.isOpen)
    #expect(rows.dropFirst().allSatisfy { $0.page.load.problem != nil })

    pages.retryFailed()
    #expect(rows.allSatisfy { $0.page.load.problem == nil })
    #expect(rows[0].page.isOpen)
  }

  @Test func onlyPagesOffScreenAreClosed() throws {
    let pages = InlineArtifactPages()
    let (seen, left) = (try InlineRow("seen", in: pages), try InlineRow("left", in: pages))

    seen.show()
    left.show()
    left.host.removeFromSuperview()
    pages.closeUnseen()

    #expect(seen.page.isOpen)
    #expect(!left.page.isOpen)
  }
}

@MainActor
private func address(_ id: String) throws -> URL {
  try #require(URL(string: "http://fixture.invalid" + VisorClient.inlineArtifactPath("TEST-1", id, version: 1)))
}

@MainActor
private struct InlineRow {
  let page: InlineArtifactPage
  let host: InlineArtifactHost
  private let window: UIWindow

  init(_ id: String, in pages: InlineArtifactPages = InlineArtifactPages()) throws {
    let origin = try #require(URL(string: "http://fixture.invalid"))
    let client = VisorClient(server: Server(origin: origin), cookie: nil, configuration: .ephemeral)

    let scene = try #require(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)

    window = UIWindow(windowScene: scene)
    page = pages.page(at: try address(id))
    host = InlineArtifactHost(page: page, pages: pages, client: client)
    host.frame = CGRect(x: 0, y: 0, width: 300, height: 400)
  }

  var web: WKWebView? { host.subviews.first as? WKWebView }
  var delegate: ArtifactPageDelegate? { web?.navigationDelegate as? ArtifactPageDelegate }

  func show() { window.addSubview(host) }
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
