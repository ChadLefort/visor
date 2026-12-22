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

  var clips: [AttachedPick] {
    let picks = PendingPicks.shared
    let conversation = conversation

    return picks.items(conversation).map { item in
      let pick = item.pick

      return AttachedPick(
        id: item.id, label: pick.label, detail: Self.detail(for: pick), isElement: pick.kind == .element,
        tag: Self.tag(for: pick), snippet: Self.snippet(for: pick), image: item.image, marked: item.marked,
        markUp: { picks.mark(item.id, in: conversation, as: $0) },
        remove: { withAnimation(ComposerLook.clipChange) { picks.remove(item.id, from: conversation) } })
    }
  }

  @discardableResult
  func removeLast() -> Bool {
    guard let last = PendingPicks.shared.items(conversation).last else { return false }

    PendingPicks.shared.remove(last.id, from: conversation)

    return true
  }

  private static func detail(for pick: BrowserPick) -> String? {
    if pick.kind == .element, let element = pick.element {
      if element.source?.file != nil { return MessagePick.selectorName(element.selector) }

      if let text = snippet(for: pick) { return text }

      return URL(string: pick.url)?.host(percentEncoded: false) ?? (pick.title.isEmpty ? nil : pick.title)
    }

    return pick.title.isEmpty ? "Browser page" : pick.title
  }

  private static func tag(for pick: BrowserPick) -> String? {
    guard pick.kind == .element, let selector = pick.element?.selector else { return nil }

    let name = MessagePick.selectorName(selector)
    let token = name.prefix { $0.isLetter || $0.isNumber || $0 == "-" }

    return token.isEmpty ? "el" : String(token)
  }

  private static func snippet(for pick: BrowserPick) -> String? {
    let text = pick.element?.text.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""

    return text.isEmpty ? nil : text
  }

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
