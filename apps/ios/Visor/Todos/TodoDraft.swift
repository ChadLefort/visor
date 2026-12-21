import SwiftUI
import VisorKit

@Observable
final class TodoDraft {
  private(set) var todo: OwnerTodo
  var title: String
  var notes: String
  var hasDue: Bool
  var due: Date
  var links: TodoLinks
  var schedule: JSONValue?
  var start: JSONValue?
  var linking = false
  private(set) var starting = false
  let events = Resource<[VisorEvent]>()

  init(todo: OwnerTodo) {
    self.todo = todo
    title = todo.title
    notes = todo.notes
    hasDue = todo.due != nil
    due = todo.due ?? Calendar.current.date(byAdding: .hour, value: 1, to: .now) ?? .now
    links = todo.links
    schedule = todo.schedule
    start = todo.start
  }

  var savable: Bool { !title.trimmingCharacters(in: .whitespaces).isEmpty }

  var zone: TimeZone { todo.timeZone.flatMap(TimeZone.init(identifier:)) ?? .current }

  var edited: [String: JSONValue] {
    todo.edit(
      title: title, notes: notes, due: hasDue ? due : nil, links: links,
      plan: TodoPlan(repeating: schedule, start: start))
  }

  func save(_ app: AppModel) {
    let body = edited
    let todo = todo

    app.perform("Couldn't save the todo") { try await $0.edit(todo, body) }
  }

  func startWork(_ app: AppModel) async -> TodoStarted? {
    let body = edited
    let changed = body != todo.edit(title: todo.title, notes: todo.notes, due: todo.due)

    starting = true

    defer { starting = false }

    let saved: OwnerTodo? =
      if changed { await app.attempt("Couldn't save the todo") { [todo] in try await $0.edit(todo, body) } } else {
        todo
      }

    guard let saved else { return nil }

    todo = saved

    return await app.attempt("Couldn't start the todo") { try await $0.start(saved) } ?? nil
  }

  func chats(_ app: AppModel) -> [LinkChat] { (app.dashboard?.conversations ?? []).map(LinkChat.init) }

  func linked(_ app: AppModel) -> [LinkChoice] {
    links.choices(projects: app.dashboard?.projects ?? [], chats: chats(app))
      + (events.value ?? []).map { .event(PlanningEvent($0)) }
  }

  func link(_ choice: LinkChoice, set: Bool, in app: AppModel) async -> Bool {
    switch choice {
    case .event(let event):
      let what = set ? "Couldn't link \(event.title)" : "Couldn't remove the link to \(event.title)"
      let series = todo.seriesID
      let done: Void? = await app.attempt(what) {
        try await $0.relink(event.id, field: "todoIds", value: series, set: set)
      }

      await loadEvents(app)

      return done != nil
    default: links.change(choice, set: set)
    }

    return true
  }

  func loadEvents(_ app: AppModel) async {
    let todo = todo

    await events.load(app.client) { try await $0.events(linkedTo: todo) }
  }
}

extension AppModel {
  func openStarted(_ started: TodoStarted) async {
    if let on = started.on {
      await openLinkedConversation(started.key, at: on)
    } else {
      path.append(.conversation(started.key))
    }
  }

  func toggle(_ todo: OwnerTodo) {
    Task {
      await attempt(todo.done ? "Couldn't reopen the todo" : "Couldn't complete the todo", TodosService.toggle(todo))
    }
  }
}

struct TodoEditorSections: View {
  @Environment(AppModel.self) private var app
  @Bindable var draft: TodoDraft
  let close: () -> Void
  #if !os(macOS)
    @State private var deleting = false
  #endif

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
        #if os(macOS)
          DatePicker("When", selection: $draft.due).datePickerStyle(.stepperField)
        #else
          DatePicker("When", selection: $draft.due).datePickerStyle(.compact)
        #endif
      }
    }
    .listRowBackground(Palette.panel)

    if draft.hasDue {
      TodoRepeatSection(schedule: $draft.schedule, due: draft.due, zone: draft.zone)
    }

    LinkedSection(
      items: draft.linked(app), remove: { choice in Task { _ = await draft.link(choice, set: false, in: app) } },
      problem: draft.events.problem.map { "Can't read its events: \($0)" }, linking: $draft.linking,
      picker: { TodoLinkPicker(draft: draft) }
    )

    if !draft.todo.done {
      TodoStartSection(
        start: $draft.start, links: draft.links,
        workflows: WorkflowName.all(app.queries[SettingsService.snapshot].value?.settings ?? [:]))

      Section {
        Button {
          Task {
            guard let started = await draft.startWork(app) else { return }

            close()
            await app.openStarted(started)
          }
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

    #if !os(macOS)
      Section {
        Button("Delete todo", role: .destructive) { deleting = true }
          .todoDeletion(draft.todo, isPresented: $deleting, deleted: close)
      }
      .listRowBackground(Palette.panel)
    #endif
  }
}

extension View {
  func todoDraft(_ draft: TodoDraft) -> some View { modifier(TodoDrafting(draft: draft)) }
}

private struct TodoDrafting: ViewModifier {
  @Environment(AppModel.self) private var app
  @Bindable var draft: TodoDraft

  func body(content: Content) -> some View {
    content
      #if !os(macOS)
        .sheet(isPresented: $draft.linking) { TodoLinkPicker(draft: draft) }
      #endif
      .task { await draft.loadEvents(app) }
      .task { await app.queries[SettingsService.snapshot].watch() }
  }
}

private struct TodoLinkPicker: View {
  @Environment(AppModel.self) private var app
  let draft: TodoDraft

  var body: some View {
    LinkPicker(
      offer: TodoLinks.offer(chats: draft.chats(app), events: true), client: app.client,
      rules: draft.links.rules(draft.linked(app))
    ) { choice, set in
      await draft.link(choice, set: set, in: app)
    }
  }
}
