import SwiftUI
import Testing
import VisorKit

@testable import Visor

@Observable
private final class Page {
  var text = "Ship it"
  var images: [ImageAttachment] = []
  var focused = false
}

private struct Chat: View {
  static let key = DraftStore.chatKey("saves-draft-test", instance: nil)

  @Bindable var page: Page

  var body: some View {
    Color.clear
      .savesDraft(Self.key, text: $page.text, images: $page.images, quote: nil)
      .environment(\.paneCue, PaneCue(focused: page.focused) {})
  }
}

@MainActor
struct SavesDraftTests {
  @Test func aMessageSentInAnotherPaneIsNoLongerWaitingInThisOne() async throws {
    let scene = try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene)
    let window = UIWindow(windowScene: scene)
    let page = Page()

    defer { DraftStore.shared.set("", for: Chat.key) }

    DraftStore.shared.set(page.text, for: Chat.key)
    window.rootViewController = UIHostingController(rootView: Chat(page: page))
    window.isHidden = false
    window.layoutIfNeeded()
    #expect(page.text == "Ship it")

    DraftStore.shared.set("", for: Chat.key)
    page.focused = true

    for _ in 0..<200 where !page.text.isEmpty { try await Task.sleep(for: .milliseconds(10)) }

    #expect(page.text.isEmpty)
  }
}
