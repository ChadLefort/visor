import SwiftUI

struct MarkdownComposer<Preview: View>: View {
  @Binding var text: String
  let prompt: String
  let busy: Bool
  var sendTitle = "Comment"
  var sendsEmpty = false
  var focused: FocusState<Bool>.Binding
  var title: String?
  var height: CGFloat = 120
  @ViewBuilder let preview: (String) -> Preview
  let send: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      MarkdownEditor(
        title, text: $text, prompt: prompt, height: .grows(min: height, max: max(height * 2, 480)),
        expands: title != nil, focused: focused, preview: preview)

      HStack {
        Spacer()

        Button(sendTitle, action: send)
          .buttonStyle(BoardButtonStyle(prominent: true, height: ToolbarButtonStyle.height))
          .keyboardShortcut(.return, modifiers: .command)
          .disabled(busy || !sendsEmpty && text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
      }
    }
  }
}
