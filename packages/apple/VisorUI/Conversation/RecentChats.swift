import VisorKit

final class OpenChat {
  let key: String
  let model: ConversationModel
  let commitLinks: CommitLinks
  let voice: ReplyVoice
  let rows = TranscriptRowState()
  #if os(macOS)
    let scroll = TranscriptScroll()
    let mentions = MentionLists()
  #endif
  fileprivate weak var session: QueryStore?
  fileprivate var signIn = 0

  init(key: String, instance: LinkMember?, session: QueryStore) {
    self.key = DraftStore.chatKey(key, instance: instance?.id)
    self.session = session
    model = ConversationModel(key: key, instance: instance)
    commitLinks = CommitLinks(key: key)
    voice = ReplyVoice(chat: key)
    model.quote = DraftStore.shared.quote(for: self.key)
  }

  func appear(anew: Bool) {
    if anew, !model.isShown {
      rows.closeTool()
      rows.inlinePages.retryFailed()
    }

    model.appear(anew: anew)
  }
}

final class RecentChats {
  static let shared = RecentChats()
  private static let limit = 6

  private var chats: [OpenChat] = []
  private var signIn = 0

  init() { LowMemory.clears { [weak self] in self?.chats = [] } }

  func chat(_ key: String, on instance: LinkMember?, in session: QueryStore) -> OpenChat {
    let draftKey = DraftStore.chatKey(key, instance: instance?.id)

    if let kept = chats.first(where: { $0.key == draftKey && $0.session === session && !$0.model.isShown }) {
      return kept
    }

    let chat = OpenChat(key: key, instance: instance, session: session)

    chat.signIn = signIn

    return chat
  }

  func forget() {
    signIn += 1
    chats = []
  }

  func keep(_ chat: OpenChat) {
    // oxlint-disable-next-line visor/comments -- SwiftUI calls onDisappear at no set point before or after the views leave the window
    // The chat's views may still be on screen while it is being left.
    Task { chat.rows.inlinePages.closeUnseen() }

    guard chat.signIn == signIn else { return }

    chats.removeAll { $0.key == chat.key || $0.session !== chat.session }
    chats.append(chat)

    if chats.count > Self.limit { chats.removeFirst() }
  }
}
