import SwiftUI

struct SearchField<Accessory: View>: View {
  let prompt: String
  @Binding var text: String
  let identifier: String
  let accessory: Accessory

  init(
    _ prompt: String, text: Binding<String>, identifier: String = "search",
    @ViewBuilder accessory: () -> Accessory = { EmptyView() }
  ) {
    self.prompt = prompt
    _text = text
    self.identifier = identifier
    self.accessory = accessory()
  }

  var body: some View {
    HStack(spacing: 8) {
      Image(systemName: "magnifyingglass").foregroundStyle(Palette.dim).accessibilityHidden(true)

      TextField(prompt, text: $text)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .submitLabel(.search)
        .font(.subheadline)
        .accessibilityAddTraits(.isSearchField)
        .accessibilityIdentifier(identifier)

      if !text.isEmpty {
        Button("Clear", systemImage: "xmark.circle.fill") { text = "" }
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .foregroundStyle(Palette.dim)
      }

      accessory
    }
    .frame(minHeight: 44)
  }
}

extension View {
  func searchBar<Bar: View>(@ViewBuilder _ bar: () -> Bar) -> some View {
    let content = bar()

    return safeAreaInset(edge: .top, spacing: 0) {
      VStack(alignment: .leading, spacing: 6) { content }
        .padding(.horizontal, 16)
        .padding(.bottom, 6)
        .background(Palette.panel)
    }
  }
}
