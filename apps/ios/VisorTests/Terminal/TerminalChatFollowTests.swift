import SwiftUI
import Synchronization
import Testing
import VisorKit

@testable import Visor

@Suite(.serialized) @MainActor
struct TerminalChatFollowTests {
  @Test func aReplyThatGrowsInPlaceStaysInView() async throws {
    let chat = try await OpenTerminalChat()

    try await chat.show(reply: 60)

    #expect(chat.fromEnd <= 1)
  }

  @Test func aLongRowThatArrivesAtOnceStaysInView() async throws {
    let chat = try await OpenTerminalChat()

    try await chat.show(reply: 1, added: 80)

    #expect(chat.fromEnd <= 1)
  }

  @Test func aTallerFooterKeepsTheLatestInView() async throws {
    let chat = try await OpenTerminalChat()

    withAnimation(.snappy) { chat.footer.height = 380 }
    try await chat.settle()

    #expect(chat.fromEnd <= 1)

    try await chat.show(reply: 60)

    #expect(chat.fromEnd <= 1)
  }

  @Test func whoScrolledAwayStaysThere() async throws {
    let chat = try await OpenTerminalChat()
    let scroll = try chat.scroll

    scroll.setContentOffset(CGPoint(x: 0, y: 200), animated: true)
    try await chat.settle()

    let read = scroll.contentOffset.y

    try await chat.show(reply: 60)

    #expect(abs(scroll.contentOffset.y - read) <= 1)
  }
}

@Observable @MainActor
private final class Footer {
  var height: CGFloat = 80
}

@MainActor
private final class OpenTerminalChat {
  let footer = Footer()
  private let model = Visor.TerminalChatModel()
  private let window: UIWindow
  private let app: AppModel
  private var revision = 0

  init() async throws {
    let scene = try #require(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
    let client = try ChatFeed.client()

    window = UIWindow(windowScene: scene)
    app = AppModel(showing: client)
    window.rootViewController = UIHostingController(
      rootView: FollowedChat(model: model, footer: footer).environment(app))
    window.isHidden = false
    model.start(client: client, source: .rex(session: "session", block: "block"))
    try await show(reply: 1)
  }

  isolated deinit {
    model.stop()
    window.isHidden = true
    app.live.follow(nil, surfaces: false, arrived: { _ in }, signedOut: {})
    app.group.forget()
  }

  var scroll: UIScrollView {
    get throws {
      try #require(
        sequence(first: [window as UIView]) { level in
          let next = level.flatMap(\.subviews)

          return next.isEmpty ? nil : next
        }
        .lazy.flatMap(\.self).compactMap { $0 as? UIScrollView }.first)
    }
  }

  var fromEnd: CGFloat {
    guard let scroll = try? scroll else { return .infinity }

    return scroll.contentSize.height + scroll.adjustedContentInset.bottom - scroll.bounds.height
      - scroll.contentOffset.y
  }

  func show(reply lines: Int, added: Int? = nil) async throws {
    revision += 1
    ChatFeed.send(
      messages: (0..<30).map { ("row-\($0)", 1) } + [("reply", lines)] + (added.map { [("added", $0)] } ?? []),
      revision: revision)

    let sent = revision
    let ends = ContinuousClock.now + .seconds(10)

    while model.snapshot?.revision != sent, ContinuousClock.now < ends {
      try await Task.sleep(for: .milliseconds(10))
    }

    #expect(model.snapshot?.revision == sent)
    try await settle()
  }

  func settle() async throws { try await Task.sleep(for: .milliseconds(700)) }
}

private struct FollowedChat: View {
  let model: Visor.TerminalChatModel
  let footer: Footer

  var body: some View {
    TerminalChatTranscript(
      model: model, assistantName: "Claude Code", onAsk: { _ in }, onSendNow: {}, onOpenTerminal: {},
      onPickSession: {}, onTap: {}
    )
    .safeAreaInset(edge: .bottom) { Color.clear.frame(height: footer.height) }
  }
}

private nonisolated final class ChatFeed: URLProtocol, @unchecked Sendable {
  private static let open = Mutex<(feed: ChatFeed?, last: Data?)>((nil, nil))

  static func client() throws -> VisorClient {
    let configuration = URLSessionConfiguration.ephemeral

    open.withLock { $0 = (nil, nil) }
    configuration.protocolClasses = [ChatFeed.self]

    return VisorClient(
      server: Server(origin: try #require(URL(string: "http://follow.invalid"))), cookie: nil,
      configuration: configuration)
  }

  static func send(messages: [(id: String, lines: Int)], revision: Int) {
    let rows = messages.map { id, lines in
      let text = (0..<lines).map { "Line \($0) of \(id)" }.joined(separator: #"\n\n"#)

      return #"{"id":"\#(id)","role":"assistant","text":"\#(text)"}"#
    }
    let snapshot =
      #"{"harness":"claude","mark":"claude-code","name":"Claude Code","interrupt":"escape","status":"working","messages":[\#(rows.joined(separator: ","))],"tools":[],"agents":[],"queued":[],"hasEarlier":false,"candidates":[],"state":"ready","revision":\#(revision),"workflows":[]}"#
    let event = Data("event: chat_snapshot\ndata: \(snapshot)\n\n".utf8)

    open.withLock {
      $0.last = event
      if let feed = $0.feed { feed.client?.urlProtocol(feed, didLoad: event) }
    }
  }

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    guard let url = request.url, url.path().hasSuffix("/chat/events"),
      let response = HTTPURLResponse(
        url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "text/event-stream"])
    else { return }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    Self.open.withLock {
      $0.feed = self
      if let last = $0.last { client?.urlProtocol(self, didLoad: last) }
    }
  }

  override func stopLoading() {}
}
