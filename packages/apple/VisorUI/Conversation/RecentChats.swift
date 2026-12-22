import VisorKit

final class OpenChat {
  let key: String
  let model: ConversationModel
  let commitLinks: CommitLinks
  let voice: ReplyVoice
  let rows = TranscriptRowState()
  fileprivate weak var session: QueryStore?

  init(key: String, instance: LinkMember?, session: QueryStore) {
    self.key = DraftStore.chatKey(key, instance: instance?.id)
    self.session = session
    model = ConversationModel(key: key, instance: instance)
    commitLinks = CommitLinks(key: key)
    voice = ReplyVoice(chat: key)
    model.quote = DraftStore.shared.quote(for: self.key)
  }

  func appear(anew: Bool) {
    if anew, !model.isShown { rows.closeTool() }

    model.appear(anew: anew)
  }
}

final class RecentChats {
  static let shared = RecentChats()
  private static let limit = 6

  private var chats: [OpenChat] = []

  init() { LowMemory.clears { [weak self] in self?.chats = [] } }

  func chat(_ key: String, on instance: LinkMember?, in session: QueryStore) -> OpenChat {
    let draftKey = DraftStore.chatKey(key, instance: instance?.id)

    return chats.first { $0.key == draftKey && $0.session === session && !$0.model.isShown }
      ?? OpenChat(key: key, instance: instance, session: session)
  }

  func forget() { chats = [] }

  func keep(_ chat: OpenChat) {
    chats.removeAll { $0.key == chat.key || $0.session !== chat.session }
    chats.append(chat)

    if chats.count > Self.limit { chats.removeFirst() }
  }
}
