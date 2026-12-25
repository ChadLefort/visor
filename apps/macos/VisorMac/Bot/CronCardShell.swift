import SwiftUI
import VisorKit

struct CronCardShell<Notes: View, Footer: View>: View {
  let name: String
  let prompt: String?
  @Binding var enabled: Bool
  var wave: Int?
  @ViewBuilder let notes: Notes
  @ViewBuilder let footer: Footer

  var body: some View {
    Group {
      if let wave { card.ghost(wave, label: wave == 0 ? "Loading crons" : nil) } else { card }
    }
    .padding(Space.xl)
    .frame(maxWidth: .infinity, alignment: .leading)
    .boardCard()
  }

  private var card: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      HStack(alignment: .top, spacing: Space.md) {
        VStack(alignment: .leading, spacing: Space.xxs) {
          Text(name).font(.system(size: 17, weight: .semibold))
            .foregroundStyle(enabled ? Palette.text : Palette.muted)

          WrappingRow(spacing: Space.md, lineSpacing: Space.xxs) { notes }
            .font(.system(size: 13)).foregroundStyle(Palette.dim)
        }
        .lineLimit(1)

        Spacer(minLength: Space.md)

        Toggle("Run \(name) on schedule", isOn: $enabled).labelsHidden().toggleStyle(BoardSwitch())
      }

      if let prompt, !prompt.isEmpty {
        Text(plain(prompt)).font(.system(size: 14.5))
          .foregroundStyle(Palette.text.opacity(enabled ? 0.9 : 0.6)).lineLimit(2)
          .frame(maxWidth: .infinity, alignment: .leading)
      }

      Rectangle().fill(Palette.borderSubtle).frame(height: 1)

      HStack(alignment: .top, spacing: Space.md) { footer }
    }
  }

  private func plain(_ prompt: String) -> String {
    String(InlineMarkdown.read(prompt).characters).split(whereSeparator: \.isNewline)
      .map { $0.trimmingPrefix(/\s*(#+|[-*>]|\d+\.)\s+/) }
      .filter { !$0.isEmpty }
      .joined(separator: " ")
  }
}

struct CronNoteLabel: View {
  let note: CronNote

  var body: some View {
    HStack(spacing: Space.xs) {
      switch note.kind {
      case .project: Image(systemName: "folder")
      case .script: Image(systemName: "doc.text")
      case .discord:
        Image("Brand-Discord").renderingMode(.template).resizable().scaledToFit().frame(width: 14, height: 14)
      case .vm: Image(systemName: "shield")
      }

      Text(note.text)
    }
  }
}
