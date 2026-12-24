import SwiftUI
import VisorKit

extension View {
  func transcriptActions(_ item: TimelineItem) -> some View { modifier(TranscriptActions(item: item)) }
}

private struct TranscriptActions: ViewModifier {
  @Environment(ConversationModel.self) private var model
  @Environment(TranscriptRowState.self) private var rows
  let item: TimelineItem

  @ViewBuilder
  func body(content: Content) -> some View {
    switch item {
    case .message(let message)
    where message.thinking == nil && !message.text.isEmpty
      && (message.role == .assistant || (message.role == .user && message.shell == nil && !message.isReport)):
      content.itemActions { messageActions(message.text) }
    case .batch(_, let calls):
      content.itemActions {
        let key = ToolBatchView.key(calls)

        Button(rows.isOpen(key) ? "Hide steps" : "Show steps", systemImage: "list.bullet") {
          withAnimation(.snappy) { rows.toggle(key) }
        }
        Button("Copy summary", systemImage: "doc.on.doc") { Clipboard.copy(Timeline.summary(calls)) }
      } preview: {
        BatchPreview(calls: calls)
      }
    case .tool(let call):
      content.itemActions {
        Button("Show details", systemImage: "info.circle") { rows.show(call, in: model, onAsk: { model.send($0) }) }
        Button("Copy summary", systemImage: "doc.on.doc") { Clipboard.copy(Timeline.summary([call])) }
      }
    default:
      content
    }
  }

  @ViewBuilder
  private func messageActions(_ text: String) -> some View {
    Button("Copy", systemImage: "doc.on.doc") { Clipboard.copy(text) }
    Button("Quote in reply", systemImage: "text.quote") { model.quote = Quote.kept(text) }
  }
}

private struct BatchPreview: View {
  static let most = 8
  let calls: [ToolCall]

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text(Timeline.summary(calls)).font(.system(size: 13, weight: .semibold)).foregroundStyle(Palette.text)

      ForEach(calls.prefix(Self.most)) { call in
        ToolCallRow(call: call)
      }

      if calls.count > Self.most {
        Text("\(calls.count - Self.most) more").font(.system(size: 12)).foregroundStyle(Palette.dim)
      }
    }
  }
}
