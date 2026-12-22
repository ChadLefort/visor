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
      HStack(spacing: 0) { actions }.padding(.trailing, -PageIconButtonStyle.gap)
    }
    .frame(minHeight: ToolbarButtonStyle.height)
  }
}

extension View {
  // oxlint-disable-next-line visor/comments -- AppKit's inset table style pads above its first row
  /// An inset List on the Mac starts its first row 10 pt down, so a page header riding in one takes that back.
  func placeHeaderRow() -> some View {
    padding(.top, DesktopPage.top - 10).cardPageRow()
  }
}

struct PageIconButtonStyle: ButtonStyle {
  static let gap: CGFloat = 5
  @State private var hovering = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .labelStyle(.iconOnly)
      .font(.system(size: 16))
      .foregroundStyle(hovering || configuration.isPressed ? Palette.text : Palette.muted)
      .frame(width: 36, height: 36)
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
      // oxlint-disable-next-line visor/comments -- NSTableView widens its column to its widest row
      // A narrow page shrinks the field rather than its header row growing past the list.
      DeskSearchField(prompt: prompt, text: $text, width: nil, focusRequest: $requestingFocus)
        .frame(maxWidth: 290)
        .layoutPriority(1)
        .environment(\.toolbarItemSpaced, true)
        .focused($focused)
        .onSubmit(submit)
        .onExitCommand {
          text = ""
          open = false
        }
        .padding(.horizontal, PageIconButtonStyle.gap)
        .onAppear { if open || staysOpen { requestingFocus = true } }
        .onChange(of: focused) { if !focused, text.isEmpty { open = false } }
    } else {
      Button(prompt, systemImage: "magnifyingglass") { open = true }
        .buttonStyle(PageIconButtonStyle())
        .hint(prompt)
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
    .hint("Refresh")
    .onAppear { shown = true }
    .onDisappear { shown = false }
  }
}
