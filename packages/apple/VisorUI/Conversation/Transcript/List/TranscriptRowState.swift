import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments
/// Kept by the transcript rather than the rows: a cell that scrolls away is reused for another row, which would
/// close what it had open.
@Observable
final class TranscriptRowState {
  private var opened: Set<String> = []
  fileprivate var tool: ShownTool?

  func isOpen(_ key: String) -> Bool { opened.contains(key) }

  func toggle(_ key: String) {
    if opened.remove(key) == nil { opened.insert(key) }
  }

  func show(_ call: ToolCall, onAsk: ((String) -> Void)?) { tool = ShownTool(call: call, onAsk: onAsk) }
}

private struct ShownTool: Identifiable {
  let call: ToolCall
  let onAsk: ((String) -> Void)?

  var id: String { call.id }
}

extension View {
  func keepsTranscriptRows() -> some View { modifier(TranscriptRowKeeper()) }
}

private struct TranscriptRowKeeper: ViewModifier {
  @State private var rows = TranscriptRowState()

  func body(content: Content) -> some View {
    @Bindable var kept = rows

    content
      .environment(rows)
      .detailSheet(item: $kept.tool) { ToolSheet(call: $0.call, onAsk: $0.onAsk) }
  }
}
