import SwiftUI
import VisorKit

enum SubagentLook {
  static let side = DrawerLook.side
  static let top = DrawerLook.side
  static let gap: CGFloat = 18
}

struct SubagentTask: View {
  let assignment: String
  @Binding var expanded: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs - 2) {
      Text("Task").sectionLabel()
      MarkdownText(text: assignment).textSelection(.enabled)
    }
    .padding(.vertical, 14)
    .padding(.horizontal, 18)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.text.opacity(0.04), in: .rect(cornerRadius: 14))
    .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(Palette.text.opacity(0.06)) }
  }
}

struct SubagentReplyField: View {
  let prompt: String
  @Binding var text: String
  let sending: Bool
  let error: String?
  let send: () async -> Void
  @FocusState private var focused: Bool

  private static let height: CGFloat = 44
  private static let button: CGFloat = 32

  private var empty: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      if let error { Text(error).font(.system(size: 12.5)).foregroundStyle(Palette.red) }

      HStack(spacing: Space.xs) {
        TextField(prompt, text: $text)
          .textFieldStyle(.plain)
          .font(.system(size: 14))
          .focused($focused)
          .disabled(sending)
          .onSubmit(submit)

        Button("Send", systemImage: "arrow.up", action: submit)
          .labelStyle(.iconOnly)
          .font(.system(size: 13, weight: .bold))
          .foregroundStyle(empty ? Palette.dim : Palette.onAccent)
          .frame(width: Self.button, height: Self.button)
          .background(empty ? Palette.text.opacity(0.08) : Palette.accent, in: .circle)
          .contentShape(.circle)
          .buttonStyle(.plain)
          .disabled(sending || empty)
          .help("Send (Return)")
      }
      .padding(.leading, Space.md + 2)
      .padding(.trailing, (Self.height - Self.button) / 2)
      .frame(height: Self.height)
      .background(.black.opacity(0.22), in: .capsule)
      .overlay { Capsule().strokeBorder(focused ? Palette.accent.opacity(0.45) : Palette.text.opacity(0.08)) }
      .contentShape(.capsule)
      .onTapGesture { focused = true }
    }
    .padding(.horizontal, 26)
    .padding(.vertical, Space.md)
    .overlay(alignment: .top) { Rectangle().fill(Palette.text.opacity(0.07)).frame(height: 1) }
  }

  private func submit() {
    guard !empty, !sending else { return }

    Task { await send() }
  }
}
