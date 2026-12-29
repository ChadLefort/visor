import SwiftUI
import VisorKit

struct TodoLookup {
  struct CronNext {
    let id: String
    let label: String
  }

  let conversationsByKey: [String: Ticket]
  let projectsByPath: [String: Project]
  let cronsBySeriesID: [String: [CronNext]]

  static let empty = TodoLookup(conversationsByKey: [:], projectsByPath: [:], cronsBySeriesID: [:])

  init(
    conversationsByKey: [String: Ticket], projectsByPath: [String: Project], cronsBySeriesID: [String: [CronNext]]
  ) {
    self.conversationsByKey = conversationsByKey
    self.projectsByPath = projectsByPath
    self.cronsBySeriesID = cronsBySeriesID
  }

  init(_ dashboard: Dashboard?) {
    guard let dashboard else {
      self = .empty

      return
    }

    let all = dashboard.conversations
    var byKey: [String: Ticket] = [:]
    byKey.reserveCapacity(all.count)

    for item in all where byKey[item.key] == nil {
      byKey[item.key] = item
    }

    var byPath: [String: Project] = [:]

    if let projects = dashboard.projects {
      byPath.reserveCapacity(projects.count)

      for project in projects where byPath[project.path] == nil {
        byPath[project.path] = project
      }
    }

    var bySeries: [String: [CronNext]] = [:]

    for cron in dashboard.crons ?? [] {
      guard let next = cron.nextRun, let ids = cron.stored["context"]?["todoIds"]?.array else { continue }

      let entry = CronNext(
        id: cron.id,
        label: "Next \(TodoDetails.moment(next.formatted(.dateTime.month(.abbreviated).day()), next))")

      for value in ids {
        guard let seriesID = value.string else { continue }

        bySeries[seriesID, default: []].append(entry)
      }
    }

    conversationsByKey = byKey
    projectsByPath = byPath
    cronsBySeriesID = bySeries
  }
}

struct TodoRowsContext {
  let order: [String]
  let work: [String: TodoWork]
  let opened: String?
  var lookup: TodoLookup = .empty
  var narrow = false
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
    #if DEBUG
      let _ = HitchMeter.body("TodoListRow")
    #endif
    let work = rows.work[todo.id]
    let run = TodoRun(work)
    let near = hovering || chosen || rows.opened == todo.id

    Group {
      if rows.narrow {
        HStack(alignment: .top, spacing: 10) {
          TodoCheck(todo: todo).frame(height: 30)

          VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top, spacing: Space.xs) {
              title.frame(maxWidth: .infinity, minHeight: 24, alignment: .leading)
              actions(run, shown: near).frame(height: 24)
            }

            if !todo.done, hasStatus(run) {
              HStack(spacing: Space.sm) {
                progress(run, work: work)
                due(compact: true)
              }
            }

            TodoDetails(todo: todo, working: work?.key, lookup: rows.lookup).frame(minHeight: 20)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
      } else {
        HStack(spacing: 14) {
          TodoCheck(todo: todo).frame(height: 30)

          VStack(alignment: .leading, spacing: 6) {
            title.frame(minHeight: 24)
            TodoDetails(todo: todo, working: work?.key, lookup: rows.lookup).frame(minHeight: 20)
          }
          .frame(maxWidth: .infinity, alignment: .leading)

          HStack(spacing: Space.sm) {
            if !todo.done {
              progress(run, work: work)
              due(compact: false)
            }

            actions(run, shown: near)
          }
        }
      }
    }
    .padding(.leading, Self.lead)
    .padding(.trailing, Space.sm)
    .padding(.vertical, 14)
    .overlay(alignment: .leading) { if sortable, near { grip.transition(.opacity) } }
    .animation(DeskMotion.hover, value: near)
    .contentShape(.rect)
    .onRestingHover { hovering = $0 }
    .accessibilityAction(named: "Open details") { rows.open(todo) }
    .todoMenu(todo, deleting: $deleting) { rows.open(todo) }
  }

  private func hasStatus(_ run: TodoRun) -> Bool {
    run != .idle || (todo.dueWords != nil && todo.due != nil)
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI List onMove takes the drag from the whole row
  // The List takes the drag itself, from anywhere on the row; the grip only shows where to hold.
  private var grip: some View {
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
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

  private var title: some View {
    Text(todo.title)
      .font(.desk(.title, weight: todo.done ? .regular : .medium))
      .foregroundStyle(todo.done ? Palette.dim : Palette.text)
      .strikethrough(todo.done, color: Palette.dim)
      .lineLimit(rows.narrow ? 2 : 1)
      .fixedSize(horizontal: false, vertical: true)
      .help(todo.title)
  }

  @ViewBuilder private func due(compact: Bool) -> some View {
    if let words = todo.dueWords, let at = todo.due {
      HStack(spacing: Space.xxs) {
        Image(systemName: "calendar").font(.system(size: compact ? 11 : 12)).accessibilityHidden(true)
        Text(TodoDetails.moment(words, at)).lineLimit(1)
      }
      .font(.desk(compact ? .body : .row))
      .foregroundStyle(todo.dueTint)
      .monospacedDigit()
      .lineLimit(1)
      .fixedSize(horizontal: !compact, vertical: true)
    }
  }

  @ViewBuilder private func progress(_ run: TodoRun, work: TodoWork?) -> some View {
    switch run {
    case .working(let needsYou):
      let words = needsYou ? "Needs you" : "Working"
      let chat = work?.key.flatMap { rows.lookup.conversationsByKey[$0] }
      let there = work?.on.flatMap { URL(string: $0)?.host() ?? $0 }

      let label = HStack(spacing: Space.xxs) {
        StatusIcon(status: chat?.status ?? (needsYou ? .waiting : .running)).scaleEffect(0.7)
          .frame(width: 14, height: 14)
        Text(there.map { "\(words) on \($0)" } ?? words)
      }
      .font(.desk(.row, weight: .medium))
      .foregroundStyle(needsYou ? Palette.yellow : Palette.accent)
      .lineLimit(1)
      .fixedSize()

      if there == nil, let key = work?.key {
        Button {
          app.show([.conversation(key)])
        } label: {
          label
        }.buttonStyle(RowButtonStyle())
      } else {
        label
      }
    case .unknown:
      Text("Unknown").font(.desk(.row)).foregroundStyle(Palette.dim).fixedSize()
    case .idle:
      EmptyView()
    }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI builds a Menu's items and its AppKit button with the view, seen or not
  /// Built only on the row being pointed at, since a list builds each row as it scrolls in.
  private func actions(_ run: TodoRun, shown: Bool) -> some View {
    let starts = !todo.done && run == .idle

    return ZStack {
      if shown {
        HStack(spacing: TodoActionLabel.gap) {
          if starts {
            Button("Start chat", systemImage: "play") {
              let navigation = app.navigation

              Task { await app.start(todo, in: navigation) }
            }
            .buttonStyle(TodoStartStyle())
            .hint("Start a chat")
          }

          Menu("More", systemImage: "ellipsis") {
            TodoMenuItems(todo: todo, open: { rows.open(todo) }) { deleting = true }
          }
          .menuStyle(.button)
          .menuIndicator(.hidden)
          .buttonStyle(QuietButtonStyle())
          .hint("More")
        }
        .labelStyle(TodoActionLabel())
        .font(.desk(.body))
        .transition(.opacity)
      }
    }
    .frame(
      width: TodoActionLabel.size * (starts ? 2 : 1) + (starts ? TodoActionLabel.gap : 0), height: TodoActionLabel.size)
  }
}

private struct TodoActionLabel: LabelStyle {
  static let size: CGFloat = 32
  static let gap: CGFloat = 2

  func makeBody(configuration: Configuration) -> some View {
    configuration.icon.frame(width: Self.size, height: Self.size)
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
  let lookup: TodoLookup

  var body: some View {
    let items = details

    if !items.isEmpty {
      WrappingRow(spacing: Space.sm, lineSpacing: Space.xxs, widest: 280) { ForEach(items) { $0.view } }
        .font(.desk(.row))
        .foregroundStyle(Palette.muted)
        .lineLimit(1)
    }
  }

  private var details: [TodoDetail] {
    var seen: Set<String> = []
    let linked = (todo.conversationKeys ?? []).compactMap { key -> Ticket? in
      guard key != working, seen.insert(key).inserted else { return nil }

      return lookup.conversationsByKey[key]
    }
    let links = todo.urls?.count ?? 0
    let answered = linked.allSatisfy { $0.status == .waiting || $0.status == .completed }
    var items: [TodoDetail] = []

    if let ticket = todo.ticket { items.append(TodoDetail(ticket, lead: .jira, mono: true, tint: Palette.blue)) }

    if let path = todo.project {
      let project = lookup.projectsByPath[path]

      items.append(
        TodoDetail(
          project?.name ?? ProjectGroups.repositoryName(path), lead: .project(project),
          tint: project?.tint == nil ? nil : Palette.text))
    }

    if let repeating { items.append(TodoDetail(repeating, lead: .symbol("repeat"))) }

    items += linked.map { chat in
      TodoDetail(chat.summary, lead: .chat(chat), id: chat.key) {
        app.show([.conversation(chat.key)])
      }
    }

    if !(todo.done && todo.repeats) {
      items += (lookup.cronsBySeriesID[todo.seriesID] ?? []).map { cron in
        TodoDetail(cron.label, lead: .symbol("clock"), id: cron.id)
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
  var action: (() -> Void)?

  init(
    _ text: String, lead: Lead, id: String? = nil, mono: Bool = false, tint: Color? = nil,
    action: (() -> Void)? = nil
  ) {
    self.id = id ?? text
    self.text = text
    self.lead = lead
    self.mono = mono
    self.tint = tint
    self.action = action
  }

  @ViewBuilder var view: some View {
    if let action {
      Button(action: action) { label }.buttonStyle(RowButtonStyle()).pointerStyle(.link).help(text)
    } else {
      label
    }
  }

  private var label: some View {
    HStack(spacing: Space.xxs) {
      mark.frame(width: 14, height: 14).accessibilityHidden(true)
      Text(text).font(mono ? .mono(.body) : nil).lineLimit(1)
    }
    .foregroundStyle(tint ?? Palette.muted)
    .padding(.horizontal, projectTint == nil ? 0 : 6)
    .padding(.vertical, projectTint == nil ? 0 : 1)
    .background {
      if let projectTint { Capsule().fill(projectTint.opacity(0.12)) }
    }
    .overlay {
      if let projectTint { Capsule().strokeBorder(projectTint.opacity(0.35)) }
    }
  }

  private var projectTint: Color? {
    guard case .project(let project?) = lead else { return nil }

    return project.tint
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
