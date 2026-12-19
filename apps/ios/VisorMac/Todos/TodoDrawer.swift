import SwiftUI
import VisorKit

struct TodoDrawer: View {
  @Environment(AppModel.self) private var app
  @State private var draft: TodoDraft
  @State private var deleting = false
  let close: () -> Void

  init(todo: OwnerTodo, close: @escaping () -> Void) {
    _draft = State(initialValue: TodoDraft(todo: todo))
    self.close = close
  }

  var body: some View {
    VStack(spacing: 0) {
      DrawerHeader {
        TodoCheck(todo: app.dashboard?.todos?.first { $0.id == draft.todo.id } ?? draft.todo)
      } title: {
        TextField("Title", text: $draft.title, axis: .vertical)
          .textFieldStyle(.plain)
          .font(.system(size: 16, weight: .semibold))
          .foregroundStyle(draft.todo.done ? Palette.dim : Palette.text)
          .lineLimit(1...3)
      } actions: {
        EmptyView()
      }

      Form {
        Section("Notes") {
          TextField("Notes", text: $draft.notes, prompt: Text("Add notes"), axis: .vertical)
            .labelsHidden()
            .multilineTextAlignment(.leading)
            .lineLimit(3...12)
        }

        TodoEditorSections(draft: draft) { close() }
      }
      .formStyle(.grouped)
      .scrollContentBackground(.hidden)
      .frame(maxHeight: .infinity, alignment: .top)

      DrawerFooter {
        Button("Delete", systemImage: "trash", role: .destructive) { deleting = true }
          .labelStyle(.iconOnly)
          .help("Delete this todo")
          .todoDeletion(draft.todo, isPresented: $deleting, deleted: close)

        Spacer(minLength: 0)

        Button("Save") {
          draft.save(app)
          close()
        }
        .buttonStyle(BoardButtonStyle(prominent: true))
        .keyboardShortcut(.defaultAction)
        .disabled(!draft.savable)
      }
    }
    .todoDraft(draft)
  }
}
