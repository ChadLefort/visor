import SwiftUI

struct PlaceHeader<Detail: View, Actions: View>: View {
  let mark: Image
  var tint = Palette.text
  let title: String
  @ViewBuilder let detail: Detail
  @ViewBuilder let actions: Actions

  var body: some View {
    HStack(spacing: Space.sm) {
      mark.resizable().renderingMode(.template).scaledToFit().frame(width: 24, height: 24).foregroundStyle(tint)
        .accessibilityHidden(true)
      Text(title).font(.system(size: 22, weight: .semibold)).foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)
      detail
      Spacer(minLength: Space.md)
      HStack(spacing: 0) { actions }.padding(.trailing, -ToolbarButtonStyle.itemGap)
    }
    .frame(minHeight: ToolbarButtonStyle.height)
  }
}

struct PageIconButtonStyle: ButtonStyle {
  @State private var hovering = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .labelStyle(.iconOnly)
      .font(.system(size: 16))
      .foregroundStyle(hovering || configuration.isPressed ? Palette.text : Palette.muted)
      .frame(width: 32, height: 32)
      .background(Palette.text.opacity(hovering ? 0.06 : 0), in: .rect(cornerRadius: 8))
      .contentShape(.rect(cornerRadius: 8))
      .onHover { hovering = $0 }
      .padding(.horizontal, ToolbarButtonStyle.itemGap / 2)
  }
}

struct TextButtonStyle: ButtonStyle {
  var color = Palette.accent
  @Environment(\.isEnabled) private var enabled
  @State private var hovering = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 13.5, weight: .medium))
      .foregroundStyle(color.opacity(configuration.isPressed ? 0.7 : hovering ? 0.85 : 1))
      .frame(minHeight: 28)
      .contentShape(.rect)
      .onHover { hovering = $0 }
      .opacity(enabled ? 1 : 0.5)
  }
}

struct PageSearch: View {
  let prompt: String
  @Binding var text: String
  var submit: () -> Void = {}
  @State private var open = false
  @FocusState private var focused: Bool

  var body: some View {
    if open || !text.isEmpty {
      HStack(spacing: Space.xs) {
        Image(systemName: "magnifyingglass").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
        TextField(prompt, text: $text).textFieldStyle(.plain).font(.system(size: 13.5))
          .focused($focused)
          .onSubmit(submit)
          .onExitCommand {
            text = ""
            open = false
          }

        if !text.isEmpty {
          Button("Clear", systemImage: "xmark.circle.fill") { text = "" }
            .labelStyle(.iconOnly).buttonStyle(.plain).foregroundStyle(Palette.dim)
        }
      }
      .frame(width: 290)
      .searchGlass(height: ToolbarButtonStyle.height)
      .padding(.horizontal, ToolbarButtonStyle.itemGap)
      .onAppear { focused = open }
      .onChange(of: focused) { if !focused, text.isEmpty { open = false } }
    } else {
      Button(prompt, systemImage: "magnifyingglass") { open = true }
        .buttonStyle(PageIconButtonStyle())
        .help(prompt)
    }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI NavigationStack keeps covered pages alive
/// A page pushed over it in a navigation stack keeps it alive, so its Command-R holds only while it shows.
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
    .buttonStyle(PageIconButtonStyle())
    .disabled(running)
    .keyboardShortcut(shown ? KeyboardShortcut("r", modifiers: .command) : nil)
    .help("Refresh")
    .onAppear { shown = true }
    .onDisappear { shown = false }
  }
}
