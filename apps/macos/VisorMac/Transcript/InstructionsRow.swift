import SwiftUI
import VisorKit

struct InstructionsRow: View {
  @Environment(TranscriptRowState.self) private var rows
  let message: Message
  let stage: String?

  var body: some View {
    let open = rows.isOpen(message.id)
    let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)

    VStack(alignment: .leading, spacing: Space.sm) {
      if let stage {
        Text("Stage instructions").font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)
        Text("Workflow · \(stage)").font(.mono(13)).foregroundStyle(Palette.muted)
      }

      Button {
        withAnimation(.snappy) { rows.toggle(message.id) }
      } label: {
        HStack(spacing: Space.xs) {
          Image(systemName: "chevron.right")
            .font(.system(size: 10, weight: .semibold))
            .rotationEffect(.degrees(open ? 90 : 0))
            .foregroundStyle(Palette.dim)
          Text(stage == nil ? "Instructions" : "Stage instructions").font(.system(size: 14))
            .foregroundStyle(Palette.muted)
        }
        .padding(.leading, Space.sm)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityValue(open ? "Shown" : "Folded")

      if open {
        MarkdownText(text: message.text)
          .padding(Space.md)
          .frame(maxWidth: .infinity, alignment: .leading)
          .background(Palette.text.opacity(0.04), in: .rect(cornerRadius: 10))
      }
    }
    .padding(.horizontal, Space.md)
    .padding(.vertical, Space.md)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.panel.opacity(0.5), in: shape)
    .overlay { shape.strokeBorder(Palette.blue.opacity(0.3)) }
  }
}
