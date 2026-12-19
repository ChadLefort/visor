import SwiftUI
import VisorKit

struct ComposerPicks {
  struct Message {
    let text: String
    let images: [ImageAttachment]
    let sent: () -> Void
  }

  let conversation: String

  var waiting: Bool { !PendingPicks.shared.items(conversation).isEmpty }

  var chips: some View { PickChips(conversation: conversation) }

  func message(_ text: String, images: [ImageAttachment]) throws -> Message {
    let picks = PendingPicks.shared
    let conversation = conversation

    guard let outgoing = picks.outgoing(conversation) else { return Message(text: text, images: images) {} }

    let most = AttachmentLimits.server.images

    guard images.count + outgoing.images.count <= most else { throw PicksTooMany(most: most) }

    return Message(
      text: [text, outgoing.text].filter { !$0.isEmpty }.joined(separator: "\n\n"), images: images + outgoing.images
    ) { picks.sent(outgoing, in: conversation) }
  }
}

struct PicksTooMany: LocalizedError {
  let most: Int

  var errorDescription: String? { "Send up to \(most) images and picks at once." }
}
