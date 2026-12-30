import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI lazy stacks drop the state of views scrolled away, so the owner keeps the text and what was typed survives
struct MarkdownInPlaceEditor<Preview: View>: View {
  @Binding var text: String
  let saved: String
  let prompt: String
  var saveTitle = "Save"
  var allowsEmpty = false
  var height = MarkdownEditorHeight.grows(min: 120, max: 480)
  var savingTitle = "Saving…"
  var lead = AnyView(EmptyView())
  @ViewBuilder let preview: (String) -> Preview
  let save: () async -> Bool
  let close: () -> Void
  @State private var saving = false
  @FocusState private var focused: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      MarkdownEditor(
        nil, text: $text, prompt: prompt, height: height, expands: false, focused: $focused, preview: preview)

      HStack(spacing: Space.xs) {
        lead
        Spacer(minLength: 0)

        Button("Cancel", action: close).buttonStyle(BoardButtonStyle())

        SaveButton(saving ? savingTitle : saveTitle, action: send)
          .buttonStyle(BoardButtonStyle(prominent: true))
          .disabled(text == saved || !allowsEmpty && blank)
      }
    }
    .disabled(saving)
    .background { OpeningFocus(untouched: text == saved) { focused = true } }
  }

  private var blank: Bool { text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

  private func send() {
    Task {
      saving = true
      defer { saving = false }

      if await save() { close() }
    }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI lazy stacks build a view again when it scrolls back, and one with something typed must not take focus again
private struct OpeningFocus: View {
  @State private var untouched: Bool
  private let focus: () -> Void

  init(untouched: Bool, focus: @escaping () -> Void) {
    _untouched = State(initialValue: untouched)
    self.focus = focus
  }

  var body: some View {
    if untouched { Color.clear.takesWindowFocus(focus) }
  }
}
