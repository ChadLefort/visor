import SwiftUI

struct SearchField<Accessory: View>: View {
  @Environment(\.searchInBarFocus) private var barFocus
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
    bar.onAppear {
      if let barFocus, barFocus.wrappedValue {
        typing = true
        barFocus.wrappedValue = false
      }
    }
  }

  #if os(macOS)
    // oxlint-disable-next-line visor/comments -- macOS ends editing on a click outside the field
    // A click anywhere else ends a Mac's typing.
    private var bar: some View { field }
  #else
    private var bar: some View {
      GlassEffectContainer {
        HStack(spacing: 8) {
          field

          if typing, barFocus == nil {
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
    }
  #endif

  private var field: some View {
    HStack(spacing: 8) {
      Image(systemName: "magnifyingglass").foregroundStyle(Palette.dim).accessibilityHidden(true)

      TextField(prompt, text: $text)
        .focused($typing)
        .verbatimInput()
        .submitLabel(.search)
        #if !os(macOS)
          .font(.subheadline)
        #endif
        .accessibilityAddTraits(.isSearchField)
        .accessibilityIdentifier(identifier)

      #if os(macOS)
        VimFieldBadge(focused: typing)
      #endif

      if !text.isEmpty {
        Button("Clear", systemImage: "xmark.circle.fill") { text = "" }
          .labelStyle(.iconOnly)
          .hint("Clear search")
          .buttonStyle(.plain)
          .foregroundStyle(Palette.dim)
      }

      accessory
    }
    #if os(macOS)
      .searchGlass()
      .vimFieldChrome(focused: typing, in: Capsule(), badge: nil)
    #else
      .padding(.leading, 14)
      .padding(.trailing, 10)
      .frame(minHeight: 44)
      .glassEffect(Palette.glass.interactive(), in: .capsule)
    #endif
  }
}

extension View {
  func searchBar<Bar: View>(@ViewBuilder _ bar: () -> Bar) -> some View {
    let content = bar()

    return pinnedBar(.top) { VStack(alignment: .leading, spacing: 6) { content } }
  }

  func searchInBar(
    _ prompt: String, text: Binding<String>, identifier: String = "search", enabled: Bool = true
  )
    -> some View
  {
    searchInBar(text: text, enabled: enabled) { SearchField(prompt, text: text, identifier: identifier) }
  }

  func searchInBar<Field: View>(
    text: Binding<String>, enabled: Bool = true, @ViewBuilder field: @escaping () -> Field
  )
    -> some View
  {
    modifier(SearchInBar(text: text, enabled: enabled, field: field))
  }
}

extension EnvironmentValues {
  @Entry var searchInBarFocus: Binding<Bool>? = nil
}
