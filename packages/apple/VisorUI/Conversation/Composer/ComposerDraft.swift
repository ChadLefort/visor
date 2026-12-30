import Foundation
import Observation
import VisorKit

@Observable @MainActor
final class ComposerDraft {
  let key: String?
  let buffer: ComposerTextBuffer
  @ObservationIgnored let dictation = Dictation()
  var images: [ImageAttachment] {
    didSet { if let key { DraftStore.shared.images[key] = images.isEmpty ? nil : images } }
  }

  var files: [UploadedFile] {
    didSet { if let key { DraftStore.shared.files[key] = files.isEmpty ? nil : files } }
  }

  var fileMentions: [FileMention] {
    didSet { if let key { DraftStore.shared.fileMentions[key] = fileMentions.isEmpty ? nil : fileMentions } }
  }

  private(set) var stashed: Bool

  var text: String {
    get { buffer.text }
    set { buffer.replaceAll(with: newValue) }
  }

  init(key: String) {
    let buffer = ComposerTextBuffer(DraftStore.shared.draft(for: key))

    buffer.onChange = { _, next in DraftStore.shared.set(next, for: key) }
    self.key = key
    self.buffer = buffer
    images = DraftStore.shared.images[key] ?? []
    files = DraftStore.shared.files[key] ?? []
    fileMentions = DraftStore.shared.fileMentions[key] ?? []
    stashed = DraftStore.shared.hasStash(for: key)
  }

  init() {
    key = nil
    buffer = ComposerTextBuffer()
    images = []
    files = []
    fileMentions = []
    stashed = false
  }

  func clear() { apply(.empty) }

  func dictate() {
    if dictation.active {
      dictation.finish()
    } else {
      dictation.start(into: ComposerTextSource.buffer(buffer).binding)
    }
  }

  func restore(_ message: WithdrawnMessage) {
    buffer.replaceAll(with: message.appended(to: buffer.text))
    images += message.images
  }

  func stash() {
    guard let key else { return }

    let current = ComposerStash(content: buffer.text, images: images, files: files, fileMentions: fileMentions)

    guard let swapped = DraftStore.shared.swapStash(current, for: key) else { return }

    apply(swapped)
    stashed = DraftStore.shared.hasStash(for: key)
  }

  func unstash() {
    guard let key, let parked = DraftStore.shared.takeStash(for: key) else { return }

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
