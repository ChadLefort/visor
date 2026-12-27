import Foundation
import SwiftUI
import Synchronization
import Testing
import VisorKit

@testable import Visor

private nonisolated final class FinishedChat: URLProtocol, @unchecked Sendable {
  static let marks = Mutex(0)

  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

  override func startLoading() {
    guard let url = request.url,
      let response = HTTPURLResponse(
        url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])
    else { return }

    let body: String

    switch url.path() {
    case "/api/dashboard":
      body = #"""
        {"tickets":[],"archivedCount":0,"chats":[{"key":"chat-1","source":"local","kind":"chat","summary":"Done",
          "description":"","mode":"manual","status":"waiting","stage":"chat","stages":[],"unseenCompletion":true,
          "completion":{"id":"answer-1","at":"2026-12-12T10:00:00Z"},
          "createdAt":"2026-12-12T10:00:00Z","updatedAt":"2026-12-12T10:00:00Z","results":[]}]}
        """#
    case "/api/conversations/seen":
      Self.marks.withLock { $0 += 1 }
      body = #"{"key":"chat-1","completion":"answer-1","viewed":true}"#
    default: body = "{}"
    }

    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: Data(body.utf8))
    client?.urlProtocolDidFinishLoading(self)
  }

  override func stopLoading() {}
}

@MainActor
struct UnseenPaneTests {
  @Test func anAnswerBehindAFilledPaneStaysUnreadUntilItsPaneShows() async throws {
    let configuration = URLSessionConfiguration.ephemeral

    configuration.protocolClasses = [FinishedChat.self]

    let server = Server(origin: try #require(URL(string: "https://unseen-pane.local:3141")))
    let app = AppModel(showing: VisorClient(server: server, cookie: nil, configuration: configuration))
    let model = ConversationModel(key: "chat-1")

    defer {
      model.stop()
      app.live.follow(nil, surfaces: false, arrived: { _ in }, signedOut: {})
      app.group.forget()
    }

    await app.live.refresh()
    model.inView = false
    model.learn(from: app)
    await model.start(app, typeSize: .large)

    let chat = try #require(app.conversation("chat-1"))

    #expect(chat.unseenCompletion == true)
    #expect(FinishedChat.marks.withLock { $0 } == 0)

    model.inView = true

    for _ in 0..<200 where FinishedChat.marks.withLock({ $0 }) == 0 { try await Task.sleep(for: .milliseconds(10)) }

    #expect(FinishedChat.marks.withLock { $0 } == 1)
  }
}
