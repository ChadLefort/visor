import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- UIKit menu behavior seen on iOS 26
// A popover rather than a Menu: a Menu adds its checkmark column when the first choice is ticked,
// which shifts every row, and redraws its rows with a crossfade on each tick.
struct ConversationFilterMenu: View {
  let label: String
  let headings: [ConversationFilters.Heading]
  @Binding var chosen: Set<String>
  @State private var open = false

  var body: some View {
    Button {
      open = true
    } label: {
      Label(label, systemImage: "line.3.horizontal.decrease")
        .foregroundStyle(chosen.isEmpty ? Palette.text : Palette.accent)
    }
    .popover(isPresented: $open) {
      ViewThatFits(in: .vertical) {
        choices
        ScrollView { choices }
      }
      .frame(width: 280)
      .presentationCompactAdaptation(.popover)
    }
  }

  private var choices: some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(headings) { heading in
        Text(heading.label)
          .font(.caption)
          .foregroundStyle(Palette.muted)
          .padding(.horizontal, 16)
          .padding(.top, 12)
          .padding(.bottom, 4)
          .accessibilityAddTraits(.isHeader)

        ForEach(heading.choices) { choice in row(choice) }
      }

      Divider().padding(.top, 8)

      Button {
        chosen = []
      } label: {
        Label("Clear filters", systemImage: "xmark")
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, 16)
          .padding(.vertical, 12)
          .contentShape(.rect)
      }
      .buttonStyle(FilterRowStyle())
      .foregroundStyle(chosen.isEmpty ? Palette.dim : Palette.text)
      .disabled(chosen.isEmpty)
    }
    .padding(.bottom, 4)
  }

  private func row(_ choice: ConversationFilters.Choice) -> some View {
    let on = chosen.contains(choice.id)

    return Button {
      if on { chosen.remove(choice.id) } else { chosen.insert(choice.id) }
    } label: {
      HStack(spacing: 8) {
        Text(choice.label).foregroundStyle(Palette.text)
        Spacer(minLength: 8)
        Text(verbatim: "\(choice.count)").foregroundStyle(Palette.muted).monospacedDigit()
        Image(systemName: "checkmark")
          .font(.body.weight(.semibold))
          .foregroundStyle(Palette.accent)
          .opacity(on ? 1 : 0)
          .accessibilityHidden(true)
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 10)
      .contentShape(.rect)
    }
    .buttonStyle(FilterRowStyle())
    .accessibilityAddTraits(on ? .isSelected : [])
  }
}

private struct FilterRowStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label.background(configuration.isPressed ? Palette.text.opacity(0.1) : .clear)
  }
}
