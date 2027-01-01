import SwiftUI
import VisorKit

struct StartField: View {
  @Bindable var start: BrowserStart
  let says: String?
  let submit: () -> Void
  @State private var keepToken = 0

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 24, style: .continuous)

    VStack(spacing: Space.sm) {
      HStack(spacing: Space.sm) {
        Image(systemName: "magnifyingglass").font(.desk(.body)).foregroundStyle(Palette.dim)

        BrowserAddressTextField(
          text: $start.query, focused: $start.typing, placeholder: "Search or enter an address",
          size: DeskText.body.rawValue,
          selectAllToken: start.selectToken, keepFocusToken: keepToken, onEdit: {}, onMoveUp: { false },
          onMoveDown: {
            start.land()

            return true
          },
          onSubmit: submit, onCancel: escape, onTabComplete: { false }
        )
        .overlay {
          if !start.typing { Color.clear.contentShape(.rect).onTapGesture { start.focusField() } }
        }

        if !start.query.isEmpty {
          Button("Clear", systemImage: "xmark.circle.fill") { start.clear() }
            .labelStyle(.iconOnly)
            .buttonStyle(.plain)
            .font(.desk(.body))
            .foregroundStyle(Palette.dim)
            .hint("Clear")
        }
      }
      .padding(.horizontal, Space.lg)
      .frame(height: 54)
      .controlGlass(in: shape, interactive: false)
      .vimFieldChrome(focused: start.typing, in: shape, badge: nil, onLeave: escape)
      .accessibilityElement(children: .contain)
      .accessibilityLabel("Search or enter an address")

      Text(says ?? "")
        .font(.desk(.body))
        .foregroundStyle(Palette.dim)
        .lineLimit(1)
        .truncationMode(.middle)
        .frame(minHeight: 22)
        .accessibilityAddTraits(.updatesFrequently)
    }
    .frame(maxWidth: 640)
    .frame(maxWidth: .infinity)
  }

  private func escape() {
    if start.query.isEmpty { start.land() } else { start.clear() }
  }
}
