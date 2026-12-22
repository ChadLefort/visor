import SwiftUI
import VisorKit

struct TerminalChatSwitch: View {
  let terminal: TerminalPaneModel
  var side = PaneHeaderButton.side
  var toggled: () -> Void = {}
  @State private var hovered = false

  var body: some View {
    if let harness = terminal.harness {
      let open = terminal.showsChat
      let shape = RoundedRectangle(cornerRadius: 7, style: .continuous)

      Button {
        terminal.toggleChat()
        toggled()
      } label: {
        Group {
          if open {
            Image(systemName: "apple.terminal")
              .font(.system(size: side / 2, weight: .medium))
              .foregroundStyle(hovered ? Palette.text : Palette.muted)
          } else {
            ProviderMark(provider: harness.mark, size: side * 0.58)
          }
        }
        .frame(width: side, height: side)
        .background(Palette.text.opacity(hovered ? 0.1 : 0.05), in: shape)
        .contentShape(shape)
      }
      .buttonStyle(.plain)
      .onHover { hovered = $0 }
      .animation(DeskMotion.hover, value: hovered)
      .hint(open ? "Show terminal" : "Open \(harness.name) chat view")
      .accessibilityAddTraits(open ? .isSelected : [])
    }
  }
}
