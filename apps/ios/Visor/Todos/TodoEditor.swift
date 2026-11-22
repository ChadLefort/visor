import SwiftUI
import VisorKit

/// A todo's own page: its title, notes and due date, what it links, Start to put Visor on it, and
/// Delete.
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
  @State private var links: TodoLinks
  /// The events that link it, which keep the link themselves, so a change to them is made at once.
  @State private var events = Resource<[VisorEvent]>()
  @State private var linking = false

  init(todo: OwnerTodo) {
    self.todo = todo
    _title = State(initialValue: todo.title)
    _notes = State(initialValue: todo.notes)
    _hasDue = State(initialValue: todo.due != nil)
    _due = State(initialValue: todo.due ?? Calendar.current.date(byAdding: .hour, value: 1, to: .now) ?? .now)
    _links = State(initialValue: todo.links)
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

        LinkedSection(
          items: linked, remove: { change($0, set: false) },
          problem: events.problem.map { "Can't read its events: \($0)" }
        ) { linking = true }

        if !todo.done {
          Section {
            Button {
              starting = true
              Task {
                if let key = await app.attempt("Couldn't start the todo", { try await $0.start(todo) }) ?? nil {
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
      .navigationTitle(todo.done ? "Done" : "Todo")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } }
        ToolbarItem(placement: .topBarTrailing) {
          Button("Save", systemImage: "checkmark") {
            let body = todo.edit(title: title, notes: notes, due: hasDue ? due : nil, links: links)

            app.perform("Couldn't save the todo") { try await $0.edit(todo, body) }
            dismiss()
          }
          .buttonStyle(.glassProminent)
          .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty)
        }
      }
      .sheet(isPresented: $linking) {
        LinkPicker(offer: offer, client: app.client, rules: rules) { choice, set in
          await linkAsync(choice, set: set)
        }
      }
      .task { await loadEvents() }
      .confirmationDialog("Delete this todo?", isPresented: $deleting, titleVisibility: .visible) {
        Button("Delete", role: .destructive) {
          app.perform("Couldn't delete the todo") { try await $0.delete(todo) }
          dismiss()
        }
      }
    }
    .presentationDetents([.medium, .large])
  }

  /// What it links, as the web's todo shows them: a ticket, a project, events, chats and web links.
  private var linked: [LinkChoice] {
    let conversations = app.dashboard?.conversations ?? []
    let projects = app.dashboard?.projects ?? []
    let ticket = links.ticket.map { LinkChoice.ticket(TicketResult(key: $0)) }
    let project = links.project.map { path in
      LinkChoice.project(projects.first { $0.path == path } ?? Project(path: path))
    }
    let chats = links.conversationKeys.map { key in
      LinkChoice.chat(conversations.first { $0.key == key }.map(LinkChat.init) ?? LinkChat(key: key))
    }

    return [ticket, project].compactMap { $0 } + (events.value ?? []).map { .event(PlanningEvent($0)) } + chats
      + links.urls.map(LinkChoice.url)
  }

  private var offer: LinkOffer {
    LinkOffer(
      work: true, pulls: false, events: true, projects: true, web: true,
      chats: (app.dashboard?.conversations ?? []).map(LinkChat.init))
  }

  private var rules: LinkRules {
    LinkRules(
      linked: Set(linked.map(\.id)), single: [.ticket, .project],
      full: LinkRules.full([.chat: links.conversationKeys.count]))
  }

  private func change(_ choice: LinkChoice, set: Bool) {
    Task { await linkAsync(choice, set: set) }
  }

  // An event keeps its link itself, so it changes now; the rest saves with the todo.
  private func linkAsync(_ choice: LinkChoice, set: Bool) async -> Bool {
    switch choice {
    case .ticket(let ticket): links.ticket = set ? ticket.key : nil
    case .project(let project): links.project = set ? project.path : nil
    case .chat(let chat): links.conversationKeys = TodoLinks.with(links.conversationKeys, chat.key, set: set)
    case .url(let url): links.urls = TodoLinks.with(links.urls, url, set: set)
    case .event(let event):
      let what = set ? "Couldn't link \(event.title)" : "Couldn't remove the link to \(event.title)"
      let done: Void? = await app.attempt(what) {
        try await $0.relink(event.id, field: "todoIds", value: todo.seriesID, set: set)
      }

      await loadEvents()

      return done != nil
    case .todo, .pull: break
    }

    return true
  }

  private func loadEvents() async { await events.load(app.client) { try await $0.events(linkedTo: todo) } }
}
