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
  @State private var dictation = Dictation()
  @State private var sendsHeard = false

  private var empty: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      if let error { Text(error).font(.desk(.caption)).foregroundStyle(Palette.red) }

      ComposerCard<EmptyView>(
        textSource: .binding($text), focused: $focused, placeholder: prompt, dictation: dictation,
        canSend: !empty && !sending,
        chips: nil, send: submit, slim: !dictation.active
      )
      .composerControls()
      .composerPlace("subagent")
      .disabled(sending)
    }
    .padding(.horizontal, SubagentLook.side)
    .padding(.vertical, Space.md)
    .overlay(alignment: .top) { Rectangle().fill(Palette.text.opacity(0.07)).frame(height: 1) }
    .onChange(of: dictation.active) { _, active in
      if !active, sendsHeard {
        sendsHeard = false
        submit()
      }
    }
    .onDisappear { dictation.cancel() }
  }

  private func submit() {
    guard !sending else { return }

    if dictation.active {
      sendsHeard = true

      return dictation.finish()
    }

    guard !empty else { return }

    Task { await send() }
  }
}
