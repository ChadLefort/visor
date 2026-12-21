import Foundation
import Observation
import VisorKit

@Observable @MainActor
final class ConversationDraft {
  let key: String
  let buffer: ComposerTextBuffer
  var images: [ImageAttachment] {
    didSet { DraftStore.shared.setImages(images, for: key) }
  }

  var text: String {
    get { buffer.text }
    set { buffer.text = newValue }
  }

  init(key: String, instance: LinkMember?) {
    let draftKey = DraftStore.chatKey(key, instance: instance?.id)
    self.key = draftKey
    let buffer = ComposerTextBuffer(DraftStore.shared.draft(for: draftKey))
    buffer.onChange = { _, next in DraftStore.shared.set(next, for: draftKey) }
    self.buffer = buffer
    images = DraftStore.shared.images(for: draftKey)
  }

  var quote: String? { DraftStore.shared.quote(for: key) }

  func restore(_ message: WithdrawnMessage) {
    buffer.text = message.appended(to: buffer.text)
    images += message.images
  }
}
