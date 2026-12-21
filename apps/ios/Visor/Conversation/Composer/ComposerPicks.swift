import SwiftUI
import VisorKit

struct ComposerPicks {
  struct Message {
    let text: String
    let images: [ImageAttachment]
    let sent: () -> Void
  }

  let conversation: String

  var waiting: Bool { false }

  var clips: [AttachedPick] { [] }

  @discardableResult
  func removeLast() -> Bool { false }

  func message(_ text: String, images: [ImageAttachment]) throws -> Message { Message(text: text, images: images) {} }
}
