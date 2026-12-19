import Foundation
import Observation
import VisorKit

@Observable
final class ConversationDraft {
  let key: String
  var text: String
  var images: [ImageAttachment]

  init(key: String, instance: LinkMember?) {
    self.key = DraftStore.chatKey(key, instance: instance?.id)
    text = DraftStore.shared.draft(for: self.key)
    images = DraftStore.shared.images(for: self.key)
  }

  var quote: String? { DraftStore.shared.quote(for: key) }

  func restore(_ message: WithdrawnMessage) {
    text = message.appended(to: text)
    images += message.images
  }
}
