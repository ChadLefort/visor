import SwiftUI
import VisorKit

struct TodoRowsContext {
  let order: [String]
  let work: [String: TodoWork]
  let opened: String?
  let open: (OwnerTodo) -> Void
}

private enum TodoRun: Equatable {
  case working(needsYou: Bool)
  case unknown
  case idle

  init(_ work: TodoWork?) {
    switch work?.state {
    case TodoFilter.State.inProgress.rawValue: self = .working(needsYou: false)
    case TodoFilter.State.needsYou.rawValue: self = .working(needsYou: true)
    case "unknown": self = .unknown
    default: self = .idle
    }
  }
}

struct TodoListRow: View {
  static let lead: CGFloat = 18

  @Environment(AppModel.self) private var app
  let todo: OwnerTodo
  let rows: TodoRowsContext
  var sortable = true
  var chosen = false
  @State private var hovering = false
  @State private var deleting = false

  var body: some View {
    let work = rows.work[todo.id]
    let run = TodoRun(work)
    let near = hovering || chosen || rows.opened == todo.id

    HStack(spacing: 14) {
      TodoCheck(todo: todo).frame(height: 30)

      VStack(alignment: .leading, spacing: 6) {
        title.frame(minHeight: 24)
        TodoDetails(todo: todo, working: work?.key).frame(minHeight: 20)
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      HStack(spacing: Space.sm) {
        if !todo.done {
          progress(run, work: work)
          due
        }

        actions(run, shown: near)
      }
    }
    .padding(.leading, Self.lead)
    .padding(.trailing, Space.sm)
    .padding(.vertical, 14)
    .overlay(alignment: .leading) { grip(shown: near) }
    .contentShape(.rect)
    .onHover { hovering = $0 }
    .accessibilityAction(named: "Open details") { rows.open(todo) }
    .todoMenu(todo, deleting: $deleting) { rows.open(todo) }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI List onMove takes the drag from the whole row
  // The List takes the drag itself, from anywhere on the row; the grip only shows where to hold.
  private func grip(shown: Bool) -> some View {
    Grid(horizontalSpacing: 2.5, verticalSpacing: 2.5) {
      ForEach(0..<3, id: \.self) { _ in
        GridRow {
          Circle().frame(width: 2.5, height: 2.5)
          Circle().frame(width: 2.5, height: 2.5)
        }
      }
    }
    .foregroundStyle(Palette.dim)
    .frame(width: Self.lead)
    .opacity(sortable && shown ? 1 : 0)
    .animation(DeskMotion.hover, value: shown)
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

  private var title: some View {
    Text(todo.title)
      .font(.system(size: 16, weight: todo.done ? .regular : .medium))
      .foregroundStyle(todo.done ? Palette.dim : Palette.text)
      .strikethrough(todo.done, color: Palette.dim)
      .lineLimit(1)
      .help(todo.title)
  }

  @ViewBuilder private var due: some View {
    if let words = todo.dueWords, let at = todo.due {
      HStack(spacing: Space.xxs) {
        Image(systemName: "calendar").font(.system(size: 12)).accessibilityHidden(true)
        Text(TodoDetails.moment(words, at))
      }
      .font(.system(size: 14))
      .foregroundStyle(todo.dueTint)
      .monospacedDigit()
      .lineLimit(1)
      .fixedSize()
    }
  }

  @ViewBuilder private func progress(_ run: TodoRun, work: TodoWork?) -> some View {
    switch run {
    case .working(let needsYou):
      let words = needsYou ? "Needs you" : "Working"
      let chat = app.dashboard?.conversations.first { $0.key == work?.key }
      let there = work?.on.flatMap { URL(string: $0)?.host() ?? $0 }

      let label = HStack(spacing: Space.xxs) {
        StatusIcon(status: chat?.status ?? (needsYou ? .waiting : .running)).scaleEffect(0.7)
          .frame(width: 14, height: 14)
        Text(there.map { "\(words) on \($0)" } ?? words)
      }
      .font(.system(size: 14, weight: .medium))
      .foregroundStyle(needsYou ? Palette.yellow : Palette.accent)
      .lineLimit(1)
      .fixedSize()

      if there == nil, let key = work?.key {
        Button {
          app.show([.conversation(key)])
        } label: {
          label
        }.buttonStyle(.plain)
      } else {
        label
      }
    case .unknown:
      Text("Unknown").font(.system(size: 14)).foregroundStyle(Palette.dim).fixedSize()
    case .idle:
      EmptyView()
    }
  }

  private func actions(_ run: TodoRun, shown: Bool) -> some View {
    HStack(spacing: 2) {
      if !todo.done, run == .idle {
        Button("Start chat", systemImage: "play") { Task { await app.startChat(todo) } }
          .buttonStyle(TodoStartStyle())
          .help("Start a chat that works on this todo")
      }

      Menu("More", systemImage: "ellipsis") {
        TodoMenuItems(todo: todo, open: { rows.open(todo) }) { deleting = true }
      }
      .menuStyle(.button)
      .menuIndicator(.hidden)
      .buttonStyle(QuietButtonStyle())
      .help("More")
    }
    .labelStyle(TodoActionLabel())
    .font(.system(size: 13))
    .opacity(shown ? 1 : 0)
    .animation(DeskMotion.hover, value: shown)
  }
}

private struct TodoActionLabel: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.icon.frame(width: 32, height: 32)
  }
}

private struct TodoStartStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .foregroundStyle(Palette.accent)
      .background(Palette.accent.opacity(configuration.isPressed ? 0.2 : 0.12), in: .circle)
      .overlay { Circle().strokeBorder(Palette.accent.opacity(0.35)) }
      .contentShape(.circle)
  }
}

struct TodoDetails: View {
  @Environment(AppModel.self) private var app
  let todo: OwnerTodo
  let working: String?

  var body: some View {
    let items = details

    if !items.isEmpty {
      HStack(spacing: 6) {
        ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
          if index > 0 { Text("·").foregroundStyle(Palette.dim).accessibilityHidden(true) }

          item.view
        }
      }
      .font(.system(size: 14))
      .foregroundStyle(Palette.muted)
      .lineLimit(1)
    }
  }

  private var details: [TodoDetail] {
    let keys = Set(todo.conversationKeys ?? []).subtracting(working.map { [$0] } ?? [])
    let linked = app.dashboard?.conversations.filter { keys.contains($0.key) } ?? []
    let links = todo.urls?.count ?? 0
    let answered = linked.allSatisfy { $0.status == .waiting || $0.status == .completed }
    var items: [TodoDetail] = []

    if let ticket = todo.ticket { items.append(TodoDetail(ticket, lead: .jira, mono: true, tint: Palette.blue)) }

    if let path = todo.project {
      let project = app.dashboard?.projects?.first { $0.path == path }

      items.append(
        TodoDetail(
          project?.name ?? ProjectGroups.repositoryName(path), lead: .project(project),
          tint: project?.tint == nil ? nil : Palette.text))
    }

    if let repeating { items.append(TodoDetail(repeating, lead: .symbol("repeat"))) }

    items += linked.map { chat in
      TodoDetail(chat.summary, lead: .chat(chat), id: chat.key, flexible: true) {
        app.show([.conversation(chat.key)])
      }
    }

    items += runs.compactMap { cron in
      cron.nextRun.map { next in
        TodoDetail(
          "Next \(Self.moment(next.formatted(.dateTime.month(.abbreviated).day()), next))", lead: .symbol("clock"),
          id: cron.id)
      }
    }

    if links > 0 { items.append(TodoDetail(links == 1 ? "1 link" : "\(links) links", lead: .symbol("link"))) }

    if !todo.done, working == nil, !linked.isEmpty, answered {
      items.append(
        TodoDetail("Done? Check it off", lead: .symbol("checkmark"), tint: Palette.accent) { app.toggle(todo) })
    }

    return items
  }

  static func moment(_ day: String, _ at: Date) -> String {
    "\(day), \(at.formatted(date: .omitted, time: .shortened))"
  }

  private var runs: [Cron] {
    guard !(todo.done && todo.repeats) else { return [] }

    return (app.dashboard?.crons ?? []).filter { cron in
      cron.nextRun != nil
        && cron.stored["context"]?["todoIds"]?.array?.contains { $0.string == todo.seriesID } == true
    }
  }

  private var repeating: String? {
    switch TodoRepeat(todo.schedule) {
    case .never, .custom: nil
    case .monthly: TodoRepeat.day(todo.schedule).map { "Repeats monthly on day \($0)" } ?? "Repeats monthly"
    case let kind: "Repeats \(kind.rawValue)"
    }
  }
}

private struct TodoDetail: Identifiable {
  enum Lead {
    case symbol(String)
    case jira
    case project(Project?)
    case chat(Ticket)
  }

  let id: String
  let text: String
  let lead: Lead
  var mono = false
  var tint: Color?
  var flexible = false
  var action: (() -> Void)?

  init(
    _ text: String, lead: Lead, id: String? = nil, mono: Bool = false, tint: Color? = nil, flexible: Bool = false,
    action: (() -> Void)? = nil
  ) {
    self.id = id ?? text
    self.text = text
    self.lead = lead
    self.mono = mono
    self.tint = tint
    self.flexible = flexible
    self.action = action
  }

  @ViewBuilder var view: some View {
    if let action {
      Button(action: action) { label.contentShape(.rect) }.buttonStyle(.plain).pointerStyle(.link).help(text)
    } else {
      label
    }
  }

  private var label: some View {
    HStack(spacing: Space.xxs) {
      mark.frame(width: 14, height: 14).accessibilityHidden(true)
      Text(text).font(mono ? .mono(13) : nil)
    }
    .foregroundStyle(tint ?? Palette.muted)
    .frame(minWidth: flexible ? 80 : nil, maxWidth: flexible ? 280 : nil, alignment: .leading)
    .layoutPriority(flexible ? 0 : 1)
  }

  @ViewBuilder private var mark: some View {
    switch lead {
    case .symbol(let name): Image(systemName: name).font(.system(size: 12))
    case .jira: BrandMark.jira.image.resizable().renderingMode(.template).scaledToFit().frame(width: 13, height: 13)
    case .project(let project?): ProjectIcon(project: project, size: 14)
    case .project(nil): Image(systemName: "folder").font(.system(size: 12))
    case .chat(let chat): StatusIcon(ticket: chat).scaleEffect(0.7)
    }
  }
}
