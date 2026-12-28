import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments
/// Kept by the transcript rather than the rows: a cell that scrolls away is reused for another row, which would
/// close what it had open.
@Observable
final class TranscriptRowState {
  #if os(macOS)
    @ObservationIgnored let heights = TranscriptRowHeights()
  #endif
  @ObservationIgnored let inlinePages = InlineArtifactPages()
  private var opened: Set<String> = []
  fileprivate var tool: ShownTool?

  func isOpen(_ key: String) -> Bool { opened.contains(key) }

  func toggle(_ key: String) {
    if opened.remove(key) == nil { opened.insert(key) }
  }

  func closeTool() { tool = nil }

  func show(_ call: ToolCall, in model: ConversationModel?, onAsk: ((String) -> Void)?) {
    tool = ShownTool(call: model?.current(call) ?? call, onAsk: onAsk)
  }
}

private struct ShownTool: Identifiable {
  let call: ToolCall
  let onAsk: ((String) -> Void)?

  var id: String { call.id }
}

extension View {
  func keepsTranscriptRows(in rows: TranscriptRowState = TranscriptRowState()) -> some View {
    modifier(TranscriptRowKeeper(rows: rows))
  }
}

private struct TranscriptRowKeeper: ViewModifier {
  @State var rows: TranscriptRowState

  func body(content: Content) -> some View {
    @Bindable var kept = rows

    content
      .environment(rows)
      .detailSheet(item: $kept.tool) { ToolSheet(call: $0.call, onAsk: $0.onAsk) }
  }
}
