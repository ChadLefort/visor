import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI puts a drawer's toolbar items in the window toolbar
/// Close and Save sit in the drawer's own header, since a drawer's toolbar items would land in the window's toolbar.
struct TodoDrawer: View {
  @Environment(AppModel.self) private var app
  @State private var draft: TodoDraft
  let close: () -> Void

  init(todo: OwnerTodo, close: @escaping () -> Void) {
    _draft = State(initialValue: TodoDraft(todo: todo))
    self.close = close
  }

  var body: some View {
    VStack(spacing: 0) {
      HStack(spacing: Space.sm) {
        Text(draft.todo.done ? "Done" : "Todo").font(.system(size: 15, weight: .semibold))
          .foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)

        Spacer(minLength: 0)

        Button("Close", systemImage: "xmark", action: close)
          .buttonStyle(ToolbarButtonStyle(iconOnly: true))
          .help("Close (Esc)")

        Button("Save") {
          draft.save(app)
          close()
        }
        .buttonStyle(ToolbarButtonStyle(prominent: true))
        .keyboardShortcut(.defaultAction)
        .disabled(!draft.savable)
      }
      .padding([.horizontal, .top], Space.lg)
      .padding(.bottom, Space.xs)

      Form {
        Section {
          TextField("Title", text: $draft.title, axis: .vertical).font(.title3.weight(.medium))
          TextField("Notes", text: $draft.notes, axis: .vertical).lineLimit(3...12).foregroundStyle(Palette.muted)
        }

        TodoEditorSections(draft: draft) { close() }
      }
      .formStyle(.grouped)
      .scrollContentBackground(.hidden)
    }
    .todoDraft(draft)
  }
}
