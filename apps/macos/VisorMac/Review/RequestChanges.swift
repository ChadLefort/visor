import SwiftUI
import VisorKit

struct RequestChangesButton: View {
  @Environment(ConversationModel.self) private var model
  @State private var asking = false
  @State private var text = ""
  @FocusState private var focused: Bool

  var body: some View {
    Button("Request changes") { asking = true }
      .help("Tell Visor what to change before you approve")
      .anchoredPopover(isPresented: $asking, arrowEdge: .bottom) { form }
  }

  private var form: some View {
    PopoverPanel(width: PopoverWidth.rich) {
      PopoverHeading("What should change?")

      MarkdownEditor(
        nil, text: $text, prompt: "What to change, and why", height: .grows(min: 140, max: 320), expands: false,
        focused: $focused
      )
      .padding(.horizontal, Space.xxs)

      PopoverNote("Sent to the conversation as a message.")

      HStack(spacing: Space.xs) {
        Spacer(minLength: 0)
        Button("Cancel", role: .cancel) { asking = false }
          .buttonStyle(BoardButtonStyle())
          .keyboardShortcut(.cancelAction)
        Button("Send") { send() }
          .buttonStyle(BoardButtonStyle(prominent: true))
          .keyboardShortcut(.return, modifiers: .command)
          .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
      }
      .padding([.horizontal, .bottom], Space.xxs)
    }
    .onAppear { focused = true }
  }

  private func send() {
    model.send(text.trimmingCharacters(in: .whitespacesAndNewlines))
    text = ""
    asking = false
  }
}
