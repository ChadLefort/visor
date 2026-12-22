import Testing
import VisorKit

@testable import Visor

@MainActor
struct RecentChatsTests {
  private let chats = RecentChats()
  private let session = QueryStore(client: nil, disk: nil)

  private func visit(_ key: String) -> OpenChat {
    let chat = chats.chat(key, on: nil, in: session)

    chat.appear(anew: true)
    chat.model.disappear()
    chats.keep(chat)

    return chat
  }

  @Test func goingBackToAChatFindsItAsItWasLeft() {
    let left = visit("a")

    left.rows.toggle("tool")
    _ = visit("b")

    #expect(visit("a") === left)
    #expect(left.rows.isOpen("tool"))
  }

  @Test func aChatStillOnScreenIsNotShared() {
    let shown = visit("a")

    shown.appear(anew: false)

    #expect(chats.chat("a", on: nil, in: session) !== shown)
  }

  @Test func anotherSessionStartsFresh() {
    let left = visit("a")

    #expect(chats.chat("a", on: nil, in: QueryStore(client: nil, disk: nil)) !== left)
  }

  @Test func theChatOnScreenAtSignOutIsNotKept() {
    let shown = chats.chat("a", on: nil, in: session)

    chats.forget()
    chats.keep(shown)

    #expect(chats.chat("a", on: nil, in: session) !== shown)
  }

  @Test func onlyTheLastFewAreKept() {
    let first = visit("0")

    for key in 1...8 { _ = visit("\(key)") }

    #expect(chats.chat("0", on: nil, in: session) !== first)
  }
}
