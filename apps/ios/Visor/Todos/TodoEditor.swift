import SwiftUI
import VisorKit

/// A todo's own page: its title, notes and due date, Start to put Visor on it, and Delete.
struct TodoEditor: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let todo: OwnerTodo
  @State private var title: String
  @State private var notes: String
  @State private var hasDue: Bool
  @State private var due: Date
  @State private var deleting = false
  @State private var starting = false

  init(todo: OwnerTodo) {
    self.todo = todo
    _title = State(initialValue: todo.title)
    _notes = State(initialValue: todo.notes)
    _hasDue = State(initialValue: todo.due != nil)
    _due = State(initialValue: todo.due ?? Calendar.current.date(byAdding: .hour, value: 1, to: .now) ?? .now)
  }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Title", text: $title, axis: .vertical).font(.title3.weight(.medium))
          TextField("Notes", text: $notes, axis: .vertical).lineLimit(3...12).foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)

        Section {
          Toggle(isOn: $hasDue.animation()) {
            Label {
              Text("Due")
            } icon: {
              TintedIcon(symbol: "calendar", tint: Palette.red)
            }
          }

          if hasDue {
            DatePicker("When", selection: $due).datePickerStyle(.compact)
          }

          if todo.repeats {
            Label {
              Text("Repeats, as set in Visor")
            } icon: {
              TintedIcon(symbol: "repeat", tint: Palette.purple)
            }
            .foregroundStyle(Palette.muted)
          }
        }
        .listRowBackground(Palette.panel)

        if !todo.done {
          Section {
            Button {
              starting = true
              Task {
                if let key = await app.start(todo) {
                  dismiss()
                  app.path.append(.conversation(key))
                }

                starting = false
              }
            } label: {
              Label {
                Text("Start")
              } icon: {
                TintedIcon(symbol: "play.fill", tint: Palette.accent)
              }
            }
            .disabled(starting)
          } footer: {
            Text("Visor starts on it in a conversation, in the project, ticket or chat it links.")
          }
          .listRowBackground(Palette.panel)
        }

        Section {
          Button("Delete todo", role: .destructive) { deleting = true }
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .background(Palette.bg)
      .navigationTitle(todo.done ? "Done" : "Todo")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } }
        ToolbarItem(placement: .topBarTrailing) {
          Button("Save", systemImage: "checkmark") {
            app.edit(todo, title: title, notes: notes, due: hasDue ? due : nil)
            dismiss()
          }
          .buttonStyle(.glassProminent)
          .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty)
        }
      }
      .confirmationDialog("Delete this todo?", isPresented: $deleting, titleVisibility: .visible) {
        Button("Delete", role: .destructive) {
          app.delete(todo)
          dismiss()
        }
      }
    }
    .presentationDetents([.medium, .large])
  }
}
