import SwiftUI
import VisorKit

struct TodoDrawer: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  @State private var draft: TodoDraft
  @State private var deleting = false
  @FocusState private var titleFocused: Bool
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
        let vimMode: PromptMode? = titleFocused && keyboard.preferences.vim ? TextVim.shared.mode : nil

        HStack(spacing: Space.sm) {
          TextField("Title", text: $draft.title, axis: .vertical)
            .textFieldStyle(.plain)
            .font(.system(size: 16, weight: .semibold))
            .foregroundStyle(draft.todo.done ? Palette.dim : Palette.text)
            .lineLimit(1...3)
            .focused($titleFocused)
        }
        .padding(.horizontal, Space.xs)
        .padding(.vertical, Space.xxs)
        .vimFieldRing(mode: vimMode, in: RoundedRectangle(cornerRadius: Space.xs, style: .continuous))
        .vimTextField(TextVimRegistration(kind: .field, multiline: true, styled: true))
      } actions: {
        EmptyView()
      }

      ScrollView {
        Form {
          Section {
            MarkdownEditor("Notes", text: $draft.notes, prompt: "Add notes", height: .grows(min: 120, max: 360))
          }

          TodoEditorSections(draft: draft) { close() }
        }
        .formStyle(SheetForm())
        .toggleStyle(SettingsRowSwitch())
        .labeledContentStyle(SettingsRowLabeled())
        .font(.system(size: 13.5))
        .padding(DrawerLook.side)
      }
      .scrollEdgeFades()
      .frame(maxHeight: .infinity, alignment: .top)

      DrawerFooter {
        Button("Delete", systemImage: "trash", role: .destructive) { deleting = true }
          .labelStyle(.iconOnly)
          .hint("Delete todo")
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
