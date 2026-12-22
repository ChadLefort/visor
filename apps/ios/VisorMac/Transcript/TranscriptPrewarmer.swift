import SwiftUI
import VisorKit

@MainActor
final class TranscriptPrewarmer {
  private var warmedTheme: VisorTheme?
  private var warmedIDs: Set<String> = []
  private var task: Task<Void, Never>?

  func cancel() {
    task?.cancel()
    task = nil
  }

  private func resetIfThemeChanged() {
    let current = ThemeStore.shared.theme

    if warmedTheme != current {
      warmedTheme = current
      warmedIDs.removeAll(keepingCapacity: true)
    }
  }

  func prewarm(
    items: [TimelineItem], commits: [String: String], client: VisorClient?, typeSize: DynamicTypeSize
  ) {
    resetIfThemeChanged()

    var replies: [String] = []
    var written: [String] = []

    for item in items {
      guard warmedIDs.insert(item.id).inserted else { continue }

      guard case .message(let message) = item else { continue }

      if message.role == .assistant, message.thinking == nil, !message.text.isEmpty {
        replies.append(message.text)
      } else if message.role == .user, message.shell == nil, !message.isReport, !message.isInstructions,
        !message.text.isEmpty
      {
        written.append(message.text)
      }
    }

    guard !replies.isEmpty || !written.isEmpty else { return }

    let style = MarkdownStyle.current(size: typeSize)
    let bright = MarkdownStyle.current(size: typeSize, bright: true)

    task?.cancel()
    task = Task(priority: .utility) {
      let codes =
        await MarkdownRead.prewarm(texts: replies, style: style, commits: commits)
        + MarkdownRead.prewarm(texts: written, style: bright, commits: commits)

      guard let client, !codes.isEmpty, !Task.isCancelled else { return }

      for request in codes {
        if Task.isCancelled { return }

        if Highlighter.cachedColored(request, client: client, fontSize: 13) == nil {
          _ = await Highlighter.colored(request, client: client, fontSize: 13)
        }
      }
    }
  }
}
