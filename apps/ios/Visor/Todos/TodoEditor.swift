import SwiftUI
import VisorKit

struct TodoEditor: View {
  @Environment(AppModel.self) private var app
  @State private var draft: TodoDraft
  let close: () -> Void

  init(todo: OwnerTodo, close: @escaping () -> Void) {
    _draft = State(initialValue: TodoDraft(todo: todo))
    self.close = close
  }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Title", text: $draft.title, axis: .vertical).font(.title3.weight(.medium))
          TextField("Notes", text: $draft.notes, axis: .vertical).lineLimit(3...12).foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)

        TodoEditorSections(draft: draft) { close() }
      }
      .formStyle(.grouped)
      .scrollContentBackground(.hidden)
      .scrollEdgeFades()
      .navigationTitle(draft.todo.done ? "Done" : "Todo")
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { close() } }
        ToolbarItem(placement: .barConfirm) {
          Button("Save", systemImage: "checkmark") {
            draft.save(app)
            close()
          }
          .buttonStyle(.glassProminent)
          .disabled(!draft.savable)
        }
      }
      .todoDraft(draft)
    }
  }
}
