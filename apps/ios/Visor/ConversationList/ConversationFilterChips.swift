import SwiftUI
import VisorKit

struct ConversationFilterChips: View {
  let headings: [ConversationFilters.Heading]
  @Binding var chosen: Set<String>

  var body: some View {
    let picked = headings.flatMap(\.choices).filter { chosen.contains($0.id) }

    if !picked.isEmpty {
      ScrollView(.horizontal) {
        HStack(spacing: 8) {
          ForEach(picked) { chip($0) }

          Button("Clear") { chosen = [] }
            .font(.subheadline)
            .foregroundStyle(Palette.accent)
            .frame(minHeight: 44)
            .padding(.horizontal, 4)
        }
      }
      .scrollIndicators(.hidden)
    }
  }

  private func chip(_ choice: ConversationFilters.Choice) -> some View {
    Button {
      chosen.remove(choice.id)
    } label: {
      HStack(spacing: 6) {
        Text(choice.label).lineLimit(1)
        Image(systemName: "xmark").font(.caption.weight(.semibold))
      }
      .font(.subheadline.weight(.medium))
      .foregroundStyle(Palette.accent)
      .padding(.horizontal, 12)
      .frame(height: 34)
      .background(Palette.accentSoft, in: .capsule)
      .overlay(Capsule().strokeBorder(Palette.accent.opacity(0.5)))
      .frame(minHeight: 44)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Remove \(choice.label)")
  }
}
