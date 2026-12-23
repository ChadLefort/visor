import SwiftUI
import VisorKit

extension PaneModel {
  var runningProgram: String? {
    if case .terminal(let terminal) = showing { terminal.running } else { nil }
  }

  var hasUnopenedShell: Bool {
    if case .terminal(let terminal) = showing { terminal.hasUnopenedShell } else { false }
  }
}

extension View {
  func asksBeforeEndingProgram(at pane: PaneID) -> some View { modifier(TerminalCloseAsk(pane: pane)) }
}

private struct TerminalCloseAsk: ViewModifier {
  let pane: PaneID
  @Environment(PaneStore.self) private var store

  func body(content: Content) -> some View {
    let asking = Binding {
      store.closing?.anchor == pane
    } set: { shown in
      if !shown, store.closing?.anchor == pane { store.closing = nil }
    }

    content.anchoredPopover(isPresented: asking, arrowEdge: .bottom) {
      if let closing = store.closing { TerminalCloseQuestion(closing: closing) }
    }
  }
}

private struct TerminalCloseQuestion: View {
  let closing: PaneClosing
  @Environment(PaneStore.self) private var store

  var body: some View {
    PopoverPanel {
      VStack(alignment: .leading, spacing: Space.md) {
        Text(question)
          .font(.system(size: 15, weight: .semibold))
          .foregroundStyle(Palette.text)
          .fixedSize(horizontal: false, vertical: true)

        if closing.programs.count > 1 {
          Text(closing.programs.joined(separator: ", "))
            .font(.mono(12))
            .foregroundStyle(Palette.muted)
            .lineLimit(3)
        } else {
          Text("The pane closes and what's running in it stops.").foregroundStyle(Palette.muted)
        }

        HStack(spacing: Space.xs) {
          Spacer(minLength: 0)

          Button("Keep") { store.closing = nil }
            .buttonStyle(BoardButtonStyle())
            .keyboardShortcut(.cancelAction)

          Button("Close", role: .destructive) { store.confirmClosing() }
            .buttonStyle(BoardButtonStyle())
            .keyboardShortcut(.defaultAction)
        }
        .padding(.top, Space.xs)
      }
      .font(.system(size: 13))
      .padding(Space.sm)
    }
  }

  private var question: String {
    if closing.programs.count > 1 { return "Close and end \(closing.programs.count) running programs?" }

    return "Close and end \(closing.programs.first ?? "the shell")?"
  }
}
