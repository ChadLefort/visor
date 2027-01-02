import SwiftUI

extension View {
  func paneTitle() -> some View { modifier(PaneTitle()) }

  func paneHeading() -> some View { modifier(PaneHeading()) }

  func titlePill() -> some View { modifier(TitlePill()) }
}

private struct PaneTitle: ViewModifier {
  @Environment(\.paneCue) private var cue

  func body(content: Content) -> some View {
    HStack(spacing: 6) {
      if cue?.focused == true {
        Circle().fill(Palette.accent).frame(width: 7, height: 7).transition(.scale.combined(with: .opacity))
      }

      content.foregroundStyle(cue?.focused == false ? Palette.muted : Palette.text)
    }
    .animation(.snappy, value: cue?.focused)
  }
}

private struct TitlePill: ViewModifier {
  @Environment(\.paneCue) private var cue

  func body(content: Content) -> some View {
    content
      .padding(.horizontal, cue == nil ? 18 : 12)
      .padding(.vertical, 6)
      .frame(maxWidth: 250, minHeight: 44)
      .controlGlass(in: .capsule)
  }
}

private struct PaneHeading: ViewModifier {
  @Environment(\.paneCue) private var cue

  func body(content: Content) -> some View {
    if let cue {
      Button(action: cue.change) { content.contentShape(.rect) }
        .buttonStyle(.plain)
        .accessibilityHint("Changes what this pane shows")
        .accessibilityIdentifier("pane-title")
    } else {
      content
    }
  }
}

struct PaneMenuItems: View {
  @Environment(\.paneCue) private var cue

  var body: some View {
    if let cue {
      Section { Button("Change pane", systemImage: "rectangle.on.rectangle", action: cue.change) }
    }
  }
}
