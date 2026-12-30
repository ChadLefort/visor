import Foundation
import SwiftUI
import Synchronization
import Testing
import VisorKit

@testable import Visor

@MainActor
struct UnseenPaneTests {
  private nonisolated static let marks = Mutex(0)

  @Test func anAnswerBehindAFilledPaneStaysUnreadUntilItsPaneShows() async throws {
    let client = try StubVisor.client("https://unseen-pane.local:3141") { request in
      switch request.url?.path() {
      case "/api/dashboard":
        return (
          200,
          #"""
          {"tickets":[],"archivedCount":0,"chats":[{"key":"chat-1","source":"local","kind":"chat","summary":"Done",
            "description":"","mode":"manual","status":"waiting","stage":"chat","stages":[],"unseenCompletion":true,
            "completion":{"id":"answer-1","at":"2026-12-12T10:00:00Z"},
            "createdAt":"2026-12-12T10:00:00Z","updatedAt":"2026-12-12T10:00:00Z","results":[]}]}
          """#
        )
      case "/api/conversations/seen":
        Self.marks.withLock { $0 += 1 }

        return (200, #"{"key":"chat-1","completion":"answer-1","viewed":true}"#)
      default: return (200, "{}")
      }
    }
    let app = AppModel(showing: client)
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
    #expect(Self.marks.withLock { $0 } == 0)

    model.inView = true

    for _ in 0..<200 where Self.marks.withLock({ $0 }) == 0 { try await Task.sleep(for: .milliseconds(10)) }

    #expect(Self.marks.withLock { $0 } == 1)
  }
}
