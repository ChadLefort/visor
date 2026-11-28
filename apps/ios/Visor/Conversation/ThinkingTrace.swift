import SwiftUI
import VisorKit

/// The model's thinking, in ghost text under the reply's avatar column, folded to a few lines when long.
struct ThinkingTrace: View {
  let text: String
  /// Still coming in, so it shows its latest lines rather than folding.
  var streaming = false
  @State private var open = false

  var body: some View {
    let folds = !streaming && ThinkingFold.folds(text)

    VStack(alignment: .leading, spacing: 4) {
      Text(text)
        .font(.subheadline.italic())
        .foregroundStyle(Palette.dim)
        .lineLimit((folds && !open) || streaming ? ThinkingFold.lines : nil)
        // While it streams, the cut comes off the start so the newest lines stay in view.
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
