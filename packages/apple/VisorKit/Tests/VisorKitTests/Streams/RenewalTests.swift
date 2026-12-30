import Foundation
import Testing

@testable import VisorKit

private let home = Server(origin: URL(string: "https://visor.aperture.example")!)
private let linked = Server(origin: URL(string: "https://glados.aperture.example")!)
private let ended = VisorError(status: 401, message: "The stream closed.")

private func open(on client: VisorClient, renewingTo renewed: VisorClient) async throws -> ConversationSnapshot? {
  let event = try demoSnapshot()
  let refused = LiveStream(events: { AsyncThrowingStream { $0.finish(throwing: ended) } }, wait: { _ in })
  let error = await withCheckedContinuation { done in
    refused.start(refused: { done.resume(returning: $0) }, handle: { _ in })
  }

  #expect(error.signedOut)

  guard client.reopens(on: renewed) else { return nil }

  let reopened = LiveStream(events: { AsyncThrowingStream { $0.yield(event) } }, wait: { _ in })
  let read = await withCheckedContinuation { done in
    reopened.start { event in
      var feed = ConversationFeed()

      _ = feed.receive(event)
      done.resume(returning: feed.snapshot)
    }
  }

  reopened.stop()

  return read
}

@Test func aChatRefusedForAnEndedSessionOpensAgainOnTheRenewedSession() async throws {
  let lapsed = VisorClient(server: home, cookie: SessionCookie(name: "visor.session_token", value: "old"))
  let renewed = VisorClient(server: home, cookie: SessionCookie(name: "visor.session_token", value: "new"))

  #expect(try await open(on: lapsed, renewingTo: renewed) != nil)
}

@Test func aChatStaysClosedWhenTheAppWentToAnotherVisor() async throws {
  let shown = VisorClient(server: linked, cookie: nil)
  let home = VisorClient(server: home, cookie: SessionCookie(name: "visor.session_token", value: "abc"))

  #expect(try await open(on: shown, renewingTo: home) == nil)
}

@Test func aChatStaysClosedWhenTheSessionWasNotRenewed() {
  let client = VisorClient(server: home, cookie: nil)

  #expect(!client.reopens(on: client))
  #expect(!client.reopens(on: nil))
}
