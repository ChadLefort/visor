import SwiftUI
import VisorKit

struct ThinkingTrace: View {
  @Environment(TranscriptRowState.self) private var rows
  let id: String
  let text: String
  var streaming = false

  var body: some View {
    let folds = !streaming && ThinkingFold.folds(text)
    let open = rows.isOpen(id)

    VStack(alignment: .leading, spacing: 4) {
      Text(text)
        .font(ChatFont.subheadline.italic())
        .foregroundStyle(Palette.dim)
        .lineLimit((folds && !open) || streaming ? ThinkingFold.lines : nil)
        .truncationMode(streaming ? .head : .tail)
        .textSelection(.enabled)

      if folds {
        Button(open ? "Show less" : "Show all thinking") {
          withAnimation(.snappy) { rows.toggle(id) }
        }
        .font(ChatFont.caption)
        .foregroundStyle(Palette.muted)
        .buttonStyle(.plain)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Thinking")
    .underAssistant()
  }
}
