import SwiftUI

struct PageIconButtonStyle: ButtonStyle {
  static let gap: CGFloat = 5
  @State private var hovering = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .labelStyle(.iconOnly)
      .font(.desk(.body))
      .foregroundStyle(hovering || configuration.isPressed ? Palette.text : Palette.muted)
      .frame(width: ControlHeight.regular, height: ControlHeight.regular)
      .background(Palette.text.opacity(hovering ? 0.06 : 0), in: .rect(cornerRadius: 8))
      .contentShape(.rect(cornerRadius: 8))
      .onHover { hovering = $0 }
      .padding(.horizontal, Self.gap)
  }
}

struct PageSearch: View {
  let prompt: String
  @Binding var text: String
  var staysOpen = false
  var submit: () -> Void = {}
  @State private var open = false
  @State private var requestingFocus = false
  @FocusState private var focused: Bool

  var body: some View {
    if open || staysOpen || !text.isEmpty {
      DeskSearchField(prompt: prompt, text: $text, focusRequest: $requestingFocus)
        .focused($focused)
        .onSubmit(submit)
        .onExitCommand {
          text = ""
          open = false
        }
        .onAppear { if open || staysOpen { requestingFocus = true } }
        .onChange(of: focused) { if !focused, text.isEmpty { open = false } }
    } else {
      Button(prompt, systemImage: "magnifyingglass") { open = true }
        .buttonStyle(ToolbarButtonStyle(iconOnly: true))
        .hint(prompt)
    }
  }
}

// oxlint-disable-next-line visor/comments -- NavigationStack keeps covered pages alive, so this one's Command-R holds only while it shows
struct RefreshButton: View {
  let refresh: () async -> Void
  @State private var running = false
  @State private var shown = false

  var body: some View {
    Button {
      Task {
        running = true
        await refresh()
        running = false
      }
    } label: {
      Label("Refresh", systemImage: "arrow.triangle.2.circlepath").symbolEffect(.rotate, isActive: running)
    }
    .disabled(running)
    .keyboardShortcut(shown ? KeyboardShortcut("r", modifiers: .command) : nil)
    .hint("Refresh")
    .onAppear { shown = true }
    .onDisappear { shown = false }
  }
}
