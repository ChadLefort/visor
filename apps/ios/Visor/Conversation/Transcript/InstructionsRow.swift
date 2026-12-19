import SwiftUI
import VisorKit

struct InstructionsRow: View {
  @Environment(TranscriptRowState.self) private var rows
  let message: Message
  let stage: String?

  var body: some View {
    let open = rows.isOpen(message.id)

    VStack(alignment: .leading, spacing: 10) {
      Button {
        withAnimation(.snappy) { rows.toggle(message.id) }
      } label: {
        HStack(spacing: 8) {
          Image(systemName: "list.bullet.rectangle").foregroundStyle(Palette.dim)
          Text(stage.map { "\($0) instructions" } ?? "Instructions").font(ChatFont.subheadline).foregroundStyle(
            Palette.muted)
          Image(systemName: open ? "chevron.down" : "chevron.right").font(ChatFont.caption.weight(.semibold))
            .foregroundStyle(
              Palette.dim)
        }
      }
      .buttonStyle(.plain)

      if open {
        MarkdownText(text: message.text)
          .padding(14)
          .background(Palette.panelDark, in: .rect(cornerRadius: 14))
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}
