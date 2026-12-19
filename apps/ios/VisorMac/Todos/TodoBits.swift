import SwiftUI
import VisorKit

struct TodoCheck: View {
  @Environment(AppModel.self) private var app
  let todo: OwnerTodo

  var body: some View {
    Button {
      app.toggle(todo)
    } label: {
      RoundedRectangle(cornerRadius: 4, style: .continuous)
        .fill(todo.done ? Palette.accent : .clear)
        .strokeBorder(todo.done ? Palette.accent : Palette.muted, lineWidth: 1)
        .overlay {
          if todo.done {
            Image(systemName: "checkmark").font(.system(size: 12, weight: .bold)).foregroundStyle(Palette.onAccent)
          }
        }
        .frame(width: 22, height: 22)
        .padding(8)
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(todo.done ? "Reopen \(todo.title)" : "Complete \(todo.title)")
  }
}

struct TodoCapture: View {
  @Environment(AppModel.self) private var app
  var withLinks = false
  var inset = false
  @State private var text = ""
  @State private var links = TodoLinks()
  @State private var linking = false
  @State private var sending = false
  @FocusState private var focused: Bool

  static let height: CGFloat = 48

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: inset ? 8 : 12)

    HStack(spacing: Space.xs) {
      if withLinks { addButton }

      TextField("What needs doing?", text: $text).textFieldStyle(.plain).font(.system(size: 16)).focused($focused)

      if withLinks {
        ForEach(linked) { choice in
          Button {
            links.change(choice, set: false)
          } label: {
            ChipLabel(choice.name, systemImage: "xmark", active: true)
          }
          .buttonStyle(.plain)
          .accessibilityLabel("Remove \(choice.name)")
        }

        Button {
          linking = true
        } label: {
          Label("Link", systemImage: "plus").font(.system(size: 14)).foregroundStyle(
            linking ? Palette.text : Palette.muted
          )
          .padding(.horizontal, Space.sm)
          .frame(height: 34)
          .overlay {
            Capsule().strokeBorder(
              linking ? Palette.text.opacity(0.3) : Palette.border, style: StrokeStyle(dash: [4, 3]))
          }
          .contentShape(.capsule)
        }
        .buttonStyle(.plain)
        .help("Link a ticket, project, chat or web page")
        .popover(isPresented: $linking, arrowEdge: .bottom) { linkPicker }
      } else {
        addButton
      }
    }
    .padding(.leading, withLinks ? Space.xs : Space.md)
    .padding(.trailing, withLinks ? Space.xs : Space.xxs)
    .frame(maxHeight: .infinity)
    .background {
      Color.clear.windowSurface(inset ? Palette.bg : WindowLayer.sidebar, in: shape)
        .overlay { shape.strokeBorder(focused ? Palette.accent : Palette.border) }
    }
    .onSubmit(add)
    .disabled(sending)
  }

  private var addButton: some View {
    Button("Add todo", systemImage: "plus", action: add)
      .labelStyle(.iconOnly)
      .buttonStyle(.plain)
      .font(.system(size: 16))
      .foregroundStyle(text.isEmpty ? Palette.dim : Palette.accent)
      .frame(width: 36, height: 36)
      .contentShape(.rect)
      .help("Add todo")
      .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
  }

  private var linkPicker: some View {
    LinkPicker(offer: TodoLinks.offer(chats: chats, events: false), client: app.client, rules: links.rules(linked)) {
      choice, set in
      links.change(choice, set: set)

      return true
    }
  }

  private var chats: [LinkChat] { (app.dashboard?.conversations ?? []).map(LinkChat.init) }

  private var linked: [LinkChoice] { links.choices(projects: app.dashboard?.projects ?? [], chats: chats) }

  private func add() {
    let title = text.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !title.isEmpty, title.utf16.count <= ServerLimits.server.todoTitle else { return }

    sending = true

    Task {
      defer { sending = false }

      guard
        await app.attempt(
          "Couldn't add the todo",
          { [links] in
            try await $0.addTodo(NewTodo(title: title, notes: "", links: links))
          }) != nil
      else { return }

      text = ""
      links = TodoLinks()
      focused = true
    }
  }
}

private struct TodoPreview: View {
  let todo: OwnerTodo

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.xs) {
        Image(systemName: todo.done ? "checkmark.square.fill" : "square")
          .foregroundStyle(todo.done ? Palette.accent : Palette.dim)
        Text(todo.title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)
      }

      if !todo.notes.isEmpty {
        Text(todo.notes).font(.system(size: 13)).foregroundStyle(Palette.muted).lineLimit(6)
      }

      if let detail = todo.dueDetail ?? todo.dueDay {
        Label(detail, systemImage: todo.repeats ? "repeat" : "clock").font(.system(size: 12))
          .foregroundStyle(todo.dueTint)
      }

      if let ticket = todo.ticket { Text(ticket).font(.mono(12)).foregroundStyle(Palette.dim) }
    }
  }
}

extension OwnerTodo {
  var dueWords: String? {
    guard let due else { return nil }

    let calendar = Calendar.current
    let day =
      calendar.isDateInToday(due)
      ? "Today"
      : calendar.isDateInTomorrow(due)
        ? "Tomorrow"
        : due.formatted(
          calendar.isDate(due, equalTo: .now, toGranularity: .year)
            ? .dateTime.month(.abbreviated).day() : .dateTime.month(.abbreviated).day().year())

    return overdue ? "Overdue · \(day)" : day
  }

  var dueTint: Color {
    if overdue { return Palette.red }

    return due.map(Calendar.current.isDateInToday) == true ? Palette.yellow : Palette.dim
  }
}

extension View {
  func todoMenu(_ todo: OwnerTodo, edit: (() -> Void)? = nil) -> some View {
    modifier(TodoMenu(todo: todo, edit: edit))
  }
}

private struct TodoMenu: ViewModifier {
  @Environment(AppModel.self) private var app
  let todo: OwnerTodo
  let edit: (() -> Void)?
  @State private var deleting = false

  func body(content: Content) -> some View {
    content
      .itemActions {
        if let edit { Button("Edit", systemImage: "pencil", action: edit) }
        Button(
          todo.done ? "Reopen" : "Complete", systemImage: todo.done ? "arrow.uturn.backward" : "checkmark.square"
        ) { app.toggle(todo) }

        if !todo.done {
          Button("Start", systemImage: "play") { Task { await start() } }

          Menu("Due", systemImage: "calendar") {
            Button("Today") { due(0) }
            Button("Tomorrow") { due(1) }
            Button("Next week") { due(7) }
            if todo.due != nil, !todo.repeats { Button("No date") { due(nil) } }
          }
        }

        Divider()
        Button("Delete", systemImage: "trash", role: .destructive) { deleting = true }
      } preview: {
        TodoPreview(todo: todo)
      }
      .todoDeletion(todo, isPresented: $deleting)
  }

  private func start() async {
    guard let started = await app.attempt("Couldn't start the todo", { [todo] in try await $0.start(todo) }) ?? nil
    else { return }

    await app.openStarted(started)
  }

  private func due(_ days: Int?) {
    let calendar = Calendar.current
    let base = todo.due ?? calendar.date(bySettingHour: 9, minute: 0, second: 0, of: .now) ?? .now
    let today = calendar.startOfDay(for: .now)
    let date = days.flatMap { days in
      calendar.date(byAdding: .day, value: days, to: today).flatMap { day in
        calendar.date(
          bySettingHour: calendar.component(.hour, from: base), minute: calendar.component(.minute, from: base),
          second: 0, of: day)
      }
    }
    let body = todo.edit(title: todo.title, notes: todo.notes, due: date)

    app.perform("Couldn't change when it's due") { [todo] in try await $0.edit(todo, body) }
  }
}
