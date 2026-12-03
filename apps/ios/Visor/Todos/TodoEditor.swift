import SwiftUI
import VisorKit

struct TodoEditor: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @State private var todo: OwnerTodo
  @State private var title: String
  @State private var notes: String
  @State private var hasDue: Bool
  @State private var due: Date
  @State private var deleting = false
  @State private var starting = false
  @State private var links: TodoLinks
  @State private var events = Resource<[VisorEvent]>()
  @State private var linking = false
  @State private var schedule: JSONValue?
  @State private var start: JSONValue?
  @State private var settings = Resource<SettingsSnapshot>()

  init(todo: OwnerTodo) {
    _todo = State(initialValue: todo)
    _title = State(initialValue: todo.title)
    _notes = State(initialValue: todo.notes)
    _hasDue = State(initialValue: todo.due != nil)
    _due = State(initialValue: todo.due ?? Calendar.current.date(byAdding: .hour, value: 1, to: .now) ?? .now)
    _links = State(initialValue: todo.links)
    _schedule = State(initialValue: todo.schedule)
    _start = State(initialValue: todo.start)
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
              RowIcon(symbol: "calendar")
            }
          }

          if hasDue {
            DatePicker("When", selection: $due).datePickerStyle(.compact)
          }
        }
        .listRowBackground(Palette.panel)

        if hasDue {
          TodoRepeatSection(
            schedule: $schedule, due: due, zone: todo.timeZone.flatMap(TimeZone.init(identifier:)) ?? .current)
        }

        LinkedSection(
          items: linked, remove: { change($0, set: false) },
          problem: events.problem.map { "Can't read its events: \($0)" }
        ) { linking = true }

        if !todo.done {
          TodoStartSection(
            start: $start, links: links, workflows: WorkflowName.all(settings.value?.settings ?? [:]))

          Section {
            Button(action: startWork) {
              Label {
                Text("Start")
              } icon: {
                RowIcon(symbol: "play.fill")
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
            .confirmationDialog("Delete this todo?", isPresented: $deleting, titleVisibility: .visible) {
              Button("Delete", role: .destructive) {
                app.perform("Couldn't delete the todo") { try await $0.delete(todo) }
                dismiss()
              }
            }
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .navigationTitle(todo.done ? "Done" : "Todo")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } }
        ToolbarItem(placement: .topBarTrailing) {
          Button("Save", systemImage: "checkmark") {
            let body = edited

            app.perform("Couldn't save the todo") { try await $0.edit(todo, body) }
            dismiss()
          }
          .buttonStyle(.glassProminent)
          .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty)
        }
      }
      .sheet(isPresented: $linking) {
        LinkPicker(offer: TodoLinks.offer(chats: chats, events: true), client: app.client, rules: links.rules(linked)) {
          choice, set in
          await linkAsync(choice, set: set)
        }
      }
      .task { await loadEvents() }
      .task { await settings.load(app.client) { try await $0.settings() } }
    }
    .presentationDetents([.medium, .large])
  }

  private var edited: [String: JSONValue] {
    todo.edit(
      title: title, notes: notes, due: hasDue ? due : nil, links: links,
      plan: TodoPlan(repeating: schedule, start: start))
  }

  private func startWork() {
    let body = edited
    let changed = body != todo.edit(title: todo.title, notes: todo.notes, due: todo.due)

    starting = true
    Task {
      defer { starting = false }

      let saved: OwnerTodo? =
        if changed { await app.attempt("Couldn't save the todo") { try await $0.edit(todo, body) } } else { todo }

      guard let saved else { return }

      todo = saved

      let started = await app.attempt("Couldn't start the todo") { try await $0.start(saved) }

      if let started = started ?? nil {
        dismiss()

        if let on = started.on {
          await app.openLinkedConversation(started.key, at: on)
        } else {
          app.path.append(.conversation(started.key))
        }
      }
    }
  }

  private var chats: [LinkChat] { (app.dashboard?.conversations ?? []).map(LinkChat.init) }

  private var linked: [LinkChoice] {
    links.choices(projects: app.dashboard?.projects ?? [], chats: chats)
      + (events.value ?? []).map { .event(PlanningEvent($0)) }
  }

  private func change(_ choice: LinkChoice, set: Bool) {
    Task { await linkAsync(choice, set: set) }
  }

  // An event keeps its link itself, so it changes now; the rest saves with the todo.
  private func linkAsync(_ choice: LinkChoice, set: Bool) async -> Bool {
    switch choice {
    case .event(let event):
      let what = set ? "Couldn't link \(event.title)" : "Couldn't remove the link to \(event.title)"
      let done: Void? = await app.attempt(what) {
        try await $0.relink(event.id, field: "todoIds", value: todo.seriesID, set: set)
      }

      await loadEvents()

      return done != nil
    default: links.change(choice, set: set)
    }

    return true
  }

  private func loadEvents() async { await events.load(app.client) { try await $0.events(linkedTo: todo) } }
}
