import Foundation
import SwiftUI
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

  @Test(arguments: ["location.reload()", "location.href = location.href.split('#')[0]"])
  func aPageCannotLoadItselfAgain(script: String) async throws {
    let server = try SilentServer()
    let page = try Page(patience: .seconds(60), origin: server.origin)

    try await page.shows("<p>Chart</p>")
    try await page.runs(script)

    #expect(!server.wasAsked)

    #expect(page.web.opened.isEmpty)
    #expect(page.load.shown)
    #expect(page.load.problem == nil)
  }

  @Test(arguments: [
    "location.href = 'https://example.test/'", "document.querySelector('a').click()", "open('https://example.test/')",
  ])
  func anInlinePageLeavesOnlyForTheLinkItsOwnerClicked(script: String) async throws {
    let link = try #require(URL(string: "https://example.test/"))
    let inline = InlineArtifactPage(url: try address("chart"))
    var left: [URL] = []
    let page = try Page(patience: .seconds(60)) { left.append($0) }

    page.delegate.inline = inline
    try await page.shows("<a href='\(link)'>Example</a>")

    try await page.runs(script)
    #expect(left.isEmpty)

    inline.click("https://elsewhere.test/", for: .seconds(60))
    try await page.runs(script)
    #expect(left.isEmpty)

    inline.click(link.absoluteString, for: .seconds(60))
    try await page.runs(script)
    try await page.runs(script)
    #expect(left == [link])
    #expect(page.load.shown)
    #expect(page.load.problem == nil)
  }

  @Test func aLoadThatRunsOutOfTimeLeavesNoCookie() async throws {
    let page = try Page(patience: .milliseconds(200), cookie: SessionCookie(name: "session", value: "secret"))

    page.delegate.open(in: page.web)
    await until { !page.web.opened.isEmpty }
    #expect(await page.cookies() == ["session"])

    await page.settles()
    #expect(page.load.problem != nil)
    await until { await page.cookies().isEmpty }
    #expect(await page.cookies().isEmpty)
  }

  @Test(arguments: [URLError.Code.cancelled, .notConnectedToInternet])
  func aLoadThatStopsLeavesNoCookie(code: URLError.Code) async throws {
    let page = try Page(patience: .seconds(60), cookie: SessionCookie(name: "session", value: "secret"))

    page.delegate.open(in: page.web)
    await until { !page.web.opened.isEmpty }
    #expect(await page.cookies() == ["session"])

    page.delegate.webView(page.web, didFailProvisionalNavigation: nil, withError: URLError(code))
    await until { await page.cookies().isEmpty }
    #expect(await page.cookies().isEmpty)
  }

  @Test func anInlinePageCannotPlayWithoutAClickOrOfferLinksItWontOpen() throws {
    let row = try InlineRow("chart")

    row.show()
    #expect(row.web?.allowsLinkPreview == false)
    #expect(row.web?.configuration.mediaTypesRequiringUserActionForPlayback == .all)
  }

  @Test func aPagesHeightChangesOnceAtATimeAndOnlyOnScreen() async throws {
    let settled = Duration.milliseconds(InlineArtifactRules.shared.settleMs) * 2
    let row = try InlineRow("chart")

    row.show()
    row.delegate?.webView(try #require(row.web), didCommit: nil)
    row.page.fit(300, wide: false)
    #expect(row.page.height == 300)

    for height in [400.0, 300, 400, 500] { row.page.fit(height, wide: false) }
    #expect(row.page.height == 300)
    await until { row.page.height != 300 }
    #expect(row.page.height == 500)

    row.host.isHidden = true
    row.page.fit(600, wide: true)
    try await Task.sleep(for: settled)
    #expect(row.page.height == 500)

    row.host.isHidden = false
    row.host.openIfSeen()
    #expect(row.page.height == 600)
    #expect(row.page.wide)
    #expect(row.web?.frame.height == 600)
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

  @Test func aRenewedClientReachesAPageWithoutLoadingItAgain() async throws {
    let server = try SilentServer()
    let (old, renewed, last) = (server.client(), server.client(), server.client())
    let pages = InlineArtifactPages()
    let page = pages.page(at: try server.address("chart"))
    let row = UIHostingController(rootView: ListedPage(page: page, pages: pages, client: old, height: 0))
    let scene = try #require(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
    let window = UIWindow(windowScene: scene)

    window.rootViewController = row
    window.isHidden = false
    defer { window.isHidden = true }
    await until { page.host != nil }
    #expect(!page.isOpen)

    row.rootView = ListedPage(page: page, pages: pages, client: renewed)
    await until { page.isOpen }

    let web = try #require(page.host?.subviews.first as? WKWebView)
    let delegate = try #require(web.navigationDelegate as? ArtifactPageDelegate)

    #expect(delegate.client === renewed)

    row.rootView = ListedPage(page: page, pages: pages, client: last)
    await until { delegate.client === last }

    #expect(delegate.client === last)
    #expect(page.host?.subviews.first === web)
  }

  @Test func pagesScrolledAwayCloseAndOpenAgain() async throws {
    let server = try SilentServer()
    let client = server.client()
    let pages = InlineArtifactPages()
    let shown = try (1...9).map { pages.page(at: try server.address("chart-\($0)")) }
    let list = TranscriptController(scroll: TranscriptScroll())
    let scene = try #require(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
    let window = UIWindow(windowScene: scene)

    list.placed = pages.openSeen
    list.content = { id in
      AnyView(ListedPage(page: shown[Int(id) ?? 0], pages: pages, client: client))
    }
    window.rootViewController = list
    window.isHidden = false
    defer { window.isHidden = true }
    window.layoutIfNeeded()
    list.show(shown.indices.map(String.init), changed: [])

    let scroll = try #require(list.view.subviews.compactMap { $0 as? UIScrollView }.first)

    list.scrollViewWillBeginDragging(scroll)

    for index in [0, 2, 4, 6, 8, 6, 4, 2, 0] {
      scroll.contentOffset.y = CGFloat(index) * ListedPage.height
      await until { shown[index].isOpen && shown[index].onScreen }

      #expect(shown[index].isOpen && shown[index].onScreen, "page \(index)")
      #expect(shown.filter(\.isOpen).count <= 4)
      #expect(shown.enumerated().allSatisfy { !$1.onScreen || abs($0 - index) <= 2 })
    }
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
    #expect(left.web == nil)
  }
}

@MainActor
private func address(_ id: String, on origin: String = "http://fixture.invalid") throws -> URL {
  try #require(URL(string: origin + VisorClient.inlineArtifactPath("TEST-1", id, version: 1)))
}

@MainActor
private func until(_ done: () async -> Bool) async {
  let ends = ContinuousClock.now + .seconds(10)

  while !(await done()), ContinuousClock.now < ends { try? await Task.sleep(for: .milliseconds(10)) }
}

private struct ListedPage: View {
  static let height: CGFloat = 500
  let page: InlineArtifactPage
  let pages: InlineArtifactPages
  let client: VisorClient
  var height = Self.height

  var body: some View {
    InlineArtifactFrame(page: page, pages: pages, client: client)
      .id(ObjectIdentifier(page.load))
      .frame(height: height)
      .opacity(page.load.shown ? 1 : 0)
  }
}

private final class SilentServer {
  let origin: URL
  private let socket: Int32

  init() throws {
    let socket = Darwin.socket(AF_INET, SOCK_STREAM, 0)
    var address = sockaddr_in()
    var size = socklen_t(MemoryLayout<sockaddr_in>.size)

    address.sin_family = sa_family_t(AF_INET)
    address.sin_addr.s_addr = inet_addr("127.0.0.1")

    let listens = withUnsafeMutablePointer(to: &address) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
        bind(socket, $0, size) == 0 && listen(socket, 64) == 0 && getsockname(socket, $0, &size) == 0
      }
    }

    try #require(listens)
    self.socket = socket
    origin = try #require(URL(string: "http://127.0.0.1:\(UInt16(bigEndian: address.sin_port))"))
  }

  deinit { close(socket) }

  var wasAsked: Bool {
    var waiting = pollfd(fd: socket, events: Int16(POLLIN), revents: 0)

    return poll(&waiting, 1, 0) > 0
  }

  @MainActor func client() -> VisorClient {
    VisorClient(server: Server(origin: origin), cookie: nil, configuration: .ephemeral)
  }

  @MainActor func address(_ id: String) throws -> URL { try VisorTests.address(id, on: origin.absoluteString) }
}

@MainActor
private struct InlineRow {
  let page: InlineArtifactPage
  let host: InlineArtifactHost
  private let server: SilentServer
  private let window: UIWindow

  init(_ id: String, in pages: InlineArtifactPages = InlineArtifactPages()) throws {
    server = try SilentServer()

    let scene = try #require(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)

    window = UIWindow(windowScene: scene)
    page = pages.page(at: try server.address(id))
    host = InlineArtifactHost(page: page, pages: pages, client: server.client())
    host.frame = CGRect(x: 0, y: 0, width: 300, height: 400)
  }

  var web: WKWebView? { host.subviews.first as? WKWebView }
  var delegate: ArtifactPageDelegate? { web?.navigationDelegate as? ArtifactPageDelegate }

  func show() {
    window.isHidden = false
    window.addSubview(host)
  }
}

@MainActor
private struct Page {
  let url: URL
  let load = PageLoad()
  let web: SilentWebView
  let delegate: ArtifactPageDelegate

  init(
    patience: Duration, origin: URL? = nil, cookie: SessionCookie? = nil,
    leaves: @escaping (URL) async -> Void = { _ in }
  ) throws {
    let origin = try #require(origin ?? URL(string: "http://fixture.invalid"))
    let client = VisorClient(server: Server(origin: origin), cookie: cookie, configuration: .ephemeral)

    url = try #require(client.address(VisorClient.artifactPath("TEST-1", "board", version: 1)))
    web = SilentWebView(frame: .zero, configuration: WKWebViewConfiguration(pagesIn: .nonPersistent()))
    delegate = ArtifactPageDelegate(url: url, client: client, load: load, patience: patience, leaves: leaves)
  }

  func shows(_ html: String) async throws {
    web.navigationDelegate = delegate
    web.uiDelegate = delegate
    web.loadHTMLString(html, baseURL: url)
    await settles()
    try #require(load.shown)
  }

  func runs(_ script: String) async throws {
    let mark = UUID().uuidString

    _ = try await web.evaluateJavaScript("\(script); setTimeout(() => { location.hash = '\(mark)'; }, 200); 0")
    await until { web.url?.fragment() == mark }
    #expect(web.url?.fragment() == mark)
  }

  func cookies() async -> [String] {
    await web.configuration.websiteDataStore.httpCookieStore.allCookies().map(\.name)
  }

  func settles() async {
    await until { load.shown || load.problem != nil }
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
