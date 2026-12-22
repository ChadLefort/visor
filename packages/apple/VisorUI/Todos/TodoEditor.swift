import SwiftUI
import VisorKit

#if canImport(UIKit)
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
        .barItems {
          ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { close() } }
          ToolbarItem(placement: .barConfirm) {
            Button("Save", systemImage: "checkmark") {
              draft.save(app)
              close()
            }
            .glassButton(prominent: true)
            .disabled(!draft.savable)
          }
        }
        .todoDraft(draft)
      }
    }
  }

  private struct TodoEditorSections: View {
    @Environment(AppModel.self) private var app
    @Bindable var draft: TodoDraft
    let close: () -> Void
    @State private var deleting = false

    var body: some View {
      Section {
        Toggle(isOn: $draft.hasDue.animation()) {
          Label {
            Text("Due")
          } icon: {
            RowIcon(symbol: "calendar")
          }
        }

        if draft.hasDue {
          DatePicker("When", selection: $draft.due).datePickerStyle(.compact)
        }
      }
      .listRowBackground(Palette.panel)

      if draft.hasDue {
        TodoRepeatSection(schedule: $draft.schedule, due: draft.due, zone: draft.zone)
      }

      LinkedSection(
        items: draft.linked(app), remove: { choice in Task { _ = await draft.link(choice, set: false, in: app) } },
        problem: draft.linksProblem, linking: $draft.linking)

      if !draft.todo.done {
        TodoStartSection(
          start: $draft.start, links: draft.links, workflows: draft.workflows(app))

        Section {
          Button {
            Task { await draft.begin(app, started: close) }
          } label: {
            Label {
              Text("Start")
            } icon: {
              RowIcon(symbol: "play.fill")
            }
          }
          .disabled(draft.starting)
        } footer: {
          Text("Visor starts on it in a conversation, in the project, ticket or chat it links.")
        }
        .listRowBackground(Palette.panel)
      }

      Section {
        Button("Delete todo", role: .destructive) { deleting = true }
          .todoDeletion(draft.todo, isPresented: $deleting, deleted: close)
      }
      .listRowBackground(Palette.panel)
    }
  }
#endif
