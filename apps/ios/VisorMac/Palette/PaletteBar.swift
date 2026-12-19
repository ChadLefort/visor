import SwiftUI
import VisorKit

struct PaletteBar: View {
  let primary: String?
  @Binding var acting: Bool
  let run: () -> Void

  var body: some View {
    HStack(spacing: Space.xs) {
      Spacer(minLength: 0)

      Button(action: run) {
        HStack(spacing: Space.xs) {
          Text(primary ?? "Open").foregroundStyle(Palette.text)
          KeyCap(text: "↩")
        }
        .barButton()
      }
      .disabled(primary == nil)

      Rectangle().fill(Palette.text.opacity(0.12)).frame(width: 1, height: 16)

      Button {
        acting.toggle()
      } label: {
        HStack(spacing: Space.xs) {
          Text("Actions")
          KeyCap(text: "⌘K")
        }
        .barButton()
      }
      .disabled(primary == nil)
    }
    .buttonStyle(QuietButtonStyle())
    .font(.system(size: 13, weight: .medium))
    .padding(.horizontal, Space.xs)
    .frame(height: 44)
    .overlay(alignment: .top) { Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1) }
  }
}

extension View {
  fileprivate func barButton() -> some View {
    padding(.leading, Space.sm).padding(.trailing, Space.xxs + 2).frame(height: 28)
  }
}

struct PaletteActions<Actions: View>: View {
  @Binding var acting: Bool
  @ViewBuilder let actions: () -> Actions

  var body: some View {
    if acting {
      ActionList(actions: actions) { acting = false }
        .frame(width: 300)
        .background(Palette.panel, in: .rect(cornerRadius: Space.sm))
        .overlay { RoundedRectangle(cornerRadius: Space.sm).strokeBorder(Palette.border) }
        .padding(.trailing, Space.xs)
        .padding(.bottom, 44 + Space.xs)
        .transition(.opacity.combined(with: .scale(scale: 0.98, anchor: .bottomTrailing)))
    }
  }
}

struct PalettePrompts: ViewModifier {
  let item: Ticket?
  @Binding var prompt: ConversationPrompt?

  func body(content: Content) -> some View {
    if let item {
      content.conversationPrompts(item, prompt: $prompt)
    } else {
      content
    }
  }
}
