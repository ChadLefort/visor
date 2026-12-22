import SwiftUI
import VisorKit

struct GitPageBar<Choices: View, Actions: View>: View {
  let git: GitModel
  @ViewBuilder let choices: Choices
  @ViewBuilder let actions: Actions
  @Environment(\.gitPageDrawer) private var drawer

  var body: some View {
    VStack(spacing: 0) {
      HStack(spacing: Space.sm) {
        Button("Back", systemImage: "chevron.left") { git.opening = nil }
          .buttonStyle(PageIconButtonStyle())
          .hint("Back")

        choices

        Spacer(minLength: Space.sm)

        actions

        if let shown = drawer?.isPresented {
          Toggle(isOn: shown) {
            Label("Details", systemImage: "sidebar.right").labelStyle(.iconOnly)
          }
          .toggleStyle(BoardChipToggleStyle())
          .hint(shown.wrappedValue ? "Hide details" : "Show details", action: "app.details")
        }
      }
      .padding(.leading, Space.xs)
      .padding(.trailing, Space.lg)
      .frame(height: 46)

      Rectangle().fill(Palette.borderSubtle).frame(height: 1)
    }
    .background(Palette.panel, ignoresSafeAreaEdges: [])
  }
}
