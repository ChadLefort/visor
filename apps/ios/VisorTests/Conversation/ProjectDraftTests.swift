import Foundation
import Testing
import VisorKit

@testable import Visor

@MainActor
@Suite(.serialized)
struct ProjectDraftTests {
  private let server = URL(string: "https://visor.example.test")
  private let picture = ImageAttachment(mimeType: "image/png", data: "aGk=")

  init() { DraftStore.shared.forget() }

  @Test func everyPageOfAProjectWritesTheSameDraft() {
    let one = DraftStore.shared.newChat(in: "/work/shop", on: server)
    let other = DraftStore.shared.newChat(in: "/work/shop", on: server)

    one.text = "Look at the orders"
    #expect(other.text == "Look at the orders")
    #expect(DraftStore.shared.newChat(in: "/work/site", on: server).text.isEmpty)
    #expect(DraftStore.shared.newChat(in: "/work/shop", on: URL(string: "https://other.example.test")).text.isEmpty)
  }

  @Test func aSentDraftIsGoneEverywhere() {
    let draft = DraftStore.shared.newChat(in: "/work/shop", on: server)

    draft.text = "Look at this"
    draft.images = [picture]
    draft.clear()

    let saved = ComposerDraft(key: draft.key ?? "")

    #expect(saved.text.isEmpty && saved.images.isEmpty)
  }

  @Test func signingOutForgetsProjectDrafts() {
    DraftStore.shared.newChat(in: "/work/shop", on: server).text = "Private words"
    DraftStore.shared.forget()

    #expect(DraftStore.shared.newChat(in: "/work/shop", on: server).text.isEmpty)
  }
}
