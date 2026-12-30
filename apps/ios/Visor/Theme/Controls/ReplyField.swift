import SwiftUI

struct SendReplyButton: View {
  var title = "Send"
  let text: String
  let sending: Bool
  let send: () async -> Void

  var body: some View {
    Button(title, systemImage: "arrow.up") {
      Task { await send() }
    }
    .labelStyle(.iconOnly)
    .glassButton(prominent: true)
    .foregroundStyle(Palette.onAccent)
    .buttonBorderShape(.circle)
    .tint(Palette.accent)
    .disabled(sending || text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
  }
}

struct ReplyField: View {
  let prompt: String
  @Binding var text: String
  var boxed = false
  let send: () async -> Bool
  @State private var sending = false
  @FocusState private var typing: Bool

  var body: some View {
    HStack(alignment: .bottom, spacing: 8) {
      TextField(prompt, text: $text, axis: .vertical)
        .textFieldStyle(.plain)
        .lineLimit(1...8)
        .focused($typing)
        .accessibilityIdentifier("comment-reply")
        .padding(.horizontal, boxed ? 12 : 0)
        .padding(.vertical, boxed ? 8 : 0)
        .background(boxed ? Palette.bg : .clear, in: .rect(cornerRadius: 12))
        .overlay { if boxed { RoundedRectangle(cornerRadius: 12).stroke(Palette.border) } }

      SendReplyButton(title: "Send reply", text: text, sending: sending) {
        sending = true

        if await send() {
          text = ""
          typing = false
        }

        sending = false
      }
    }
  }
}
