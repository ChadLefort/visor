import SwiftUI
import VisorKit

struct ThinkingTrace: View {
  let text: String
  var streaming = false
  @State private var open = false

  var body: some View {
    let folds = !streaming && ThinkingFold.folds(text)

    VStack(alignment: .leading, spacing: 4) {
      Text(text)
        .font(.subheadline.italic())
        .foregroundStyle(Palette.dim)
        .lineLimit((folds && !open) || streaming ? ThinkingFold.lines : nil)
        .truncationMode(streaming ? .head : .tail)
        .textSelection(.enabled)

      if folds {
        Button(open ? "Show less" : "Show all thinking") {
          withAnimation(.snappy) { open.toggle() }
        }
        .font(.caption)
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
