import SwiftUI

struct SearchInBar<Field: View>: ViewModifier {
  @Environment(\.dismiss) private var dismiss
  @Environment(\.isPresented) private var pushed
  @Binding var text: String
  let enabled: Bool
  let field: () -> Field
  @State private var open = false
  @State private var focusing = false

  func body(content: Content) -> some View {
    let shown = enabled && (open || !text.isEmpty)

    content
      .toolbarVisibility(shown ? .hidden : .automatic, for: .navigationBar)
      .barItems {
        if enabled, !shown {
          ToolbarItem(placement: .topBarTrailing) {
            Button("Search", systemImage: "magnifyingglass") {
              open = true
              focusing = true
            }
            .accessibilityIdentifier("search-open")
          }
        }
      }
      .pinnedBar(.top) {
        if shown {
          HStack(spacing: 8) {
            if pushed { circle("Back", "chevron.backward") { dismiss() } }

            field().environment(\.searchInBarFocus, $focusing)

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
      .controlGlass(in: .circle)
  }
}

extension View {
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
