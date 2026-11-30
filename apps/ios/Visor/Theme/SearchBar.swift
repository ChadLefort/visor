import SwiftUI

struct SearchField<Accessory: View>: View {
  @Environment(\.searchInBar) private var inBar
  let prompt: String
  @Binding var text: String
  let identifier: String
  let accessory: Accessory
  @FocusState private var typing: Bool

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
    GlassEffectContainer {
      HStack(spacing: 8) {
        field

        if typing, !inBar {
          Button("Close search", systemImage: "xmark") {
            text = ""
            typing = false
          }
          .labelStyle(.iconOnly)
          .frame(width: 44, height: 44)
          .foregroundStyle(Palette.text)
          .glassEffect(Palette.glass.interactive(), in: .circle)
          .transition(.scale.combined(with: .opacity))
        }
      }
    }
    .animation(.snappy, value: typing)
    .onAppear { if inBar { typing = true } }
  }

  private var field: some View {
    HStack(spacing: 8) {
      Image(systemName: "magnifyingglass").foregroundStyle(Palette.dim).accessibilityHidden(true)

      TextField(prompt, text: $text)
        .focused($typing)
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
    .padding(.leading, 14)
    .padding(.trailing, 10)
    .frame(minHeight: 44)
    .glassEffect(Palette.glass.interactive(), in: .capsule)
  }
}

extension View {
  func searchBar<Bar: View>(@ViewBuilder _ bar: () -> Bar) -> some View {
    let content = bar()

    return pinnedBar(.top) { VStack(alignment: .leading, spacing: 6) { content } }
  }

  func searchInBar(_ prompt: String, text: Binding<String>, identifier: String = "search") -> some View {
    searchInBar(text: text) { SearchField(prompt, text: text, identifier: identifier) }
  }

  func searchInBar<Field: View>(text: Binding<String>, @ViewBuilder field: @escaping () -> Field) -> some View {
    modifier(SearchInBar(text: text, field: field))
  }
}

extension EnvironmentValues {
  @Entry var searchInBar = false
}

private struct SearchInBar<Field: View>: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @Environment(\.isPresented) private var pushed
  @Binding var text: String
  let field: () -> Field
  @State private var open = false

  func body(content: Content) -> some View {
    let shown = open || !text.isEmpty

    content
      .toolbarVisibility(shown ? .hidden : .automatic, for: .navigationBar)
      .toolbar {
        if !shown {
          ToolbarSpacer(.fixed, placement: .topBarTrailing)
          ToolbarItem(placement: .topBarTrailing) {
            Button("Search", systemImage: "magnifyingglass") { open = true }
              .accessibilityIdentifier("search-open")
          }
          ToolbarItem(placement: .topBarTrailing) {
            Button("Go to", systemImage: "command") { app.paletteOpen = true }
              .accessibilityIdentifier("palette")
          }
        }
      }
      .pinnedBar(.top) {
        if shown {
          HStack(spacing: 8) {
            if pushed { circle("Back", "chevron.backward") { dismiss() } }

            field().environment(\.searchInBar, true)

            circle("Close search", "xmark") {
              text = ""
              open = false
            }
          }
          .transition(.move(edge: .top).combined(with: .opacity))
        }
      }
      .animation(.snappy, value: shown)
  }

  private func circle(_ title: String, _ symbol: String, action: @escaping () -> Void) -> some View {
    Button(title, systemImage: symbol, action: action)
      .labelStyle(.iconOnly)
      .font(.body.weight(.semibold))
      .foregroundStyle(Palette.text)
      .frame(width: 44, height: 44)
      .glassEffect(Palette.glass.interactive(), in: .circle)
  }
}
