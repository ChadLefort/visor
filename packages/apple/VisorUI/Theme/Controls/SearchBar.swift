#if os(iOS)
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
            .controlGlass(in: .circle)
            .transition(.scale.combined(with: .opacity))
          }
        }
      }
      .animation(.snappy, value: typing)
    }

    private var field: some View {
      HStack(spacing: 8) {
        Image(systemName: "magnifyingglass").foregroundStyle(Palette.dim).accessibilityHidden(true)

        TextField(prompt, text: $text)
          .focused($typing)
          .verbatimInput()
          .submitLabel(.search)
          .font(.subheadline)
          .accessibilityAddTraits(.isSearchField)
          .accessibilityIdentifier(identifier)

        if !text.isEmpty {
          Button("Clear", systemImage: "xmark.circle.fill") { text = "" }
            .labelStyle(.iconOnly)
            .hint("Clear search")
            .buttonStyle(.plain)
            .foregroundStyle(Palette.dim)
        }

        accessory
      }
      .padding(.leading, 14)
      .padding(.trailing, 10)
      .frame(minHeight: 44)
      .controlGlass(in: .capsule)
    }
  }

  extension View {
    func searchBar<Bar: View>(@ViewBuilder _ bar: () -> Bar) -> some View {
      let content = bar()

      return pinnedBar(.top) { VStack(alignment: .leading, spacing: 6) { content } }
    }
  }

  extension EnvironmentValues {
    @Entry var searchInBarFocus: Binding<Bool>? = nil
  }
#endif
