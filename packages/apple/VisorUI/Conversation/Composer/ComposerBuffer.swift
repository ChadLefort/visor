import SwiftUI
import VisorKit

enum ComposerMode {
  case message
  case shell
  case terminal(back: () -> Void)

  var isShell: Bool {
    if case .shell = self { true } else { false }
  }
}

@Observable @MainActor
final class ComposerTextBuffer {
  var text: String {
    didSet {
      guard text != oldValue else { return }

      let limit = (text as NSString).length

      if selectionRange.location > limit || NSMaxRange(selectionRange) > limit {
        selectionRange = NSRange(location: limit, length: 0)
      }

      sync()
      onChange?(oldValue, text)
    }
  }

  var selectionRange: NSRange {
    didSet {
      guard selectionRange != oldValue else { return }

      sync()
    }
  }

  private(set) var isEmpty: Bool
  private(set) var hasContent: Bool
  private(set) var isSlashQuery: Bool
  private(set) var activeMention: MentionQuery?
  private(set) var mentionQuery: String?
  private(set) var caretRevision = 0
  private(set) var selectionRevision = 0

  @ObservationIgnored var onChange: ((String, String) -> Void)?

  init(_ initial: String = "") {
    let end = (initial as NSString).length

    text = initial
    selectionRange = NSRange(location: end, length: 0)
    isEmpty = initial.isEmpty
    hasContent = initial.contains { !$0.isWhitespace && !$0.isNewline }
    isSlashQuery = SlashMatching.isQuery(initial)
    activeMention = MentionQuery.find(in: initial, selectionStart: end)
    mentionQuery = activeMention?.query
  }

  func moveCaretToEnd() {
    selectionRange = NSRange(location: (text as NSString).length, length: 0)
    caretRevision += 1
  }

  func replaceAll(with next: String) {
    selectionRange = NSRange(location: (next as NSString).length, length: 0)
    selectionRevision += 1
    text = next
  }

  func replaceMention(_ query: MentionQuery, with insert: String) {
    let replaced = MentionQuery.replace(in: text, query: query, with: insert)

    selectionRange = NSRange(location: replaced.cursor, length: 0)
    selectionRevision += 1
    text = replaced.text
  }

  private func sync() {
    let nextEmpty = text.isEmpty
    if isEmpty != nextEmpty { isEmpty = nextEmpty }

    let nextContent = text.contains { !$0.isWhitespace && !$0.isNewline }
    if hasContent != nextContent { hasContent = nextContent }

    let nextSlash = SlashMatching.isQuery(text)
    if isSlashQuery != nextSlash { isSlashQuery = nextSlash }

    let nextMention = MentionQuery.find(
      in: text, selectionStart: selectionRange.location, selectionEnd: NSMaxRange(selectionRange))
    if activeMention != nextMention { activeMention = nextMention }

    let nextQuery = nextMention?.query
    if mentionQuery != nextQuery { mentionQuery = nextQuery }
  }
}

enum ComposerTextSource {
  case buffer(ComposerTextBuffer)
  case binding(Binding<String>)

  @MainActor var text: String {
    switch self {
    case .buffer(let buffer): buffer.text
    case .binding(let binding): binding.wrappedValue
    }
  }

  @MainActor var isEmpty: Bool {
    switch self {
    case .buffer(let buffer): buffer.isEmpty
    case .binding(let binding): binding.wrappedValue.isEmpty
    }
  }

  @MainActor var hasContent: Bool {
    switch self {
    case .buffer(let buffer): buffer.hasContent
    case .binding(let binding): binding.wrappedValue.contains { !$0.isWhitespace && !$0.isNewline }
    }
  }

  @MainActor var isSlashQuery: Bool {
    switch self {
    case .buffer(let buffer): buffer.isSlashQuery
    case .binding(let binding): SlashMatching.isQuery(binding.wrappedValue)
    }
  }

  @MainActor var activeMention: MentionQuery? {
    switch self {
    case .buffer(let buffer): buffer.activeMention
    case .binding(let binding):
      MentionQuery.find(in: binding.wrappedValue, selectionStart: (binding.wrappedValue as NSString).length)
    }
  }

  @MainActor var mentionQuery: String? {
    switch self {
    case .buffer(let buffer): buffer.mentionQuery
    case .binding: activeMention?.query
    }
  }

  @MainActor var caretRevision: Int {
    switch self {
    case .buffer(let buffer): buffer.caretRevision
    case .binding: 0
    }
  }

  @MainActor var selectionRevision: Int {
    switch self {
    case .buffer(let buffer): buffer.selectionRevision
    case .binding: 0
    }
  }

  @MainActor var binding: Binding<String> {
    switch self {
    case .buffer(let buffer): Binding(get: { buffer.text }, set: { buffer.text = $0 })
    case .binding(let binding): binding
    }
  }

  @MainActor func selectionBinding(fallback: Binding<NSRange>) -> Binding<NSRange> {
    switch self {
    case .buffer(let buffer): Binding(get: { buffer.selectionRange }, set: { buffer.selectionRange = $0 })
    case .binding: fallback
    }
  }

  @MainActor func setText(_ next: String) {
    switch self {
    case .buffer(let buffer): buffer.replaceAll(with: next)
    case .binding(let binding): binding.wrappedValue = next
    }
  }

  @MainActor func updateTyped(_ next: String) {
    switch self {
    case .buffer(let buffer): buffer.text = next
    case .binding(let binding): binding.wrappedValue = next
    }
  }

  @MainActor func replaceMention(_ query: MentionQuery, with insert: String) {
    switch self {
    case .buffer(let buffer):
      buffer.replaceMention(query, with: insert)
    case .binding(let binding):
      binding.wrappedValue = MentionQuery.replace(in: binding.wrappedValue, query: query, with: insert).text
    }
  }
}
