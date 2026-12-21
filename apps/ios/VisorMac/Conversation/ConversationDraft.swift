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

  var files: [UploadedFile] {
    didSet { DraftStore.shared.setFiles(files, for: key) }
  }

  var fileMentions: [FileMention] {
    didSet { DraftStore.shared.setFileMentions(fileMentions, for: key) }
  }

  private(set) var stashed: Bool

  var text: String {
    get { buffer.text }
    set { buffer.replaceAll(with: newValue) }
  }

  init(key: String, instance: LinkMember?) {
    let draftKey = DraftStore.chatKey(key, instance: instance?.id)
    self.key = draftKey
    let buffer = ComposerTextBuffer(DraftStore.shared.draft(for: draftKey))
    buffer.onChange = { _, next in DraftStore.shared.set(next, for: draftKey) }
    self.buffer = buffer
    images = DraftStore.shared.images(for: draftKey)
    files = DraftStore.shared.files(for: draftKey)
    fileMentions = DraftStore.shared.fileMentions(for: draftKey)
    stashed = DraftStore.shared.hasStash(for: draftKey)
  }

  var quote: String? { DraftStore.shared.quote(for: key) }

  func restore(_ message: WithdrawnMessage) {
    buffer.replaceAll(with: message.appended(to: buffer.text))
    images += message.images
  }

  func stash() {
    let current = ComposerStash(content: buffer.text, images: images, files: files, fileMentions: fileMentions)

    guard let swapped = DraftStore.shared.swapStash(current, for: key) else { return }

    apply(swapped)
    stashed = DraftStore.shared.hasStash(for: key)
  }

  func unstash() {
    guard let parked = DraftStore.shared.takeStash(for: key) else { return }

    let current = ComposerStash(content: buffer.text, images: images, files: files, fileMentions: fileMentions)

    apply(ComposerStash.joined(current, parked))
    stashed = false
  }

  func putBack(_ failed: ComposerStash) {
    let current = ComposerStash(content: buffer.text, images: images, files: files, fileMentions: fileMentions)

    apply(ComposerStash.joined(failed, current))
  }

  private func apply(_ draft: ComposerStash) {
    buffer.replaceAll(with: draft.content)
    images = draft.images
    files = draft.files
    fileMentions = draft.fileMentions
  }
}
