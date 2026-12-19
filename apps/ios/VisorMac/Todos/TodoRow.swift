import SwiftUI
import VisorKit

struct TodoRowsContext {
  let order: [String]
  let work: [String: TodoWork]
  let opened: String?
  let open: (OwnerTodo) -> Void
}

struct TodoListRow: View {
  @Environment(AppModel.self) private var app
  let todo: OwnerTodo
  let rows: TodoRowsContext
  var sortable = true
  var chosen = false
  @State private var hovering = false

  private static let height: CGFloat = 48
  private static let radius: CGFloat = 12
  private static let line: CGFloat = 36
  private static let titleLine: CGFloat = 25

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: Self.radius, style: .continuous)
    let work = rows.work[todo.id]

    HStack(spacing: Space.sm) {
      HStack(alignment: .top, spacing: Space.sm) {
        grip
        TodoCheck(todo: todo)

        TitleAndChips {
          title
          WrappingRow(spacing: Space.xs) { chips(working: work?.key) }
        }
        .padding(.vertical, Space.xxs)
        .frame(minHeight: Self.line)
      }

      if !todo.done {
        HStack(spacing: Space.sm) {
          due
          start(work)
        }
        .fixedSize()
      }
    }
    .padding(EdgeInsets(top: 5, leading: 1, bottom: 5, trailing: 13))
    .frame(minHeight: Self.height)
    .background { surface(shape) }
    .overlay { shape.strokeBorder(edge).animation(DeskMotion.hover, value: edge) }
    .contentShape(shape)
    .onHover { hovering = $0 }
    .accessibilityAction(named: "Edit") { rows.open(todo) }
    .todoMenu(todo) { rows.open(todo) }
  }

  @ViewBuilder private func surface(_ shape: RoundedRectangle) -> some View {
    let lift = Palette.text.opacity(hovering ? 0.04 : 0)

    if todo.done {
      shape.fill(lift).animation(DeskMotion.hover, value: hovering)
    } else {
      Color.clear.windowSurface(WindowLayer.card, in: shape)
        .overlay { shape.fill(lift).animation(DeskMotion.hover, value: hovering) }
    }
  }

  private var edge: Color {
    rows.opened == todo.id || chosen ? Palette.accent : hovering ? Palette.border : Palette.borderSubtle
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI List onMove takes the drag from the whole row
  // The List takes the drag itself, from anywhere on the row.
  private var grip: some View {
    Grid(horizontalSpacing: 3, verticalSpacing: 3) {
      ForEach(0..<3, id: \.self) { _ in
        GridRow {
          Circle().frame(width: 2.5, height: 2.5)
          Circle().frame(width: 2.5, height: 2.5)
        }
      }
    }
    .foregroundStyle(hovering ? Palette.muted : Palette.dim)
    .frame(width: 24, height: Self.line)
    .opacity(sortable ? 1 : 0)
    .accessibilityHidden(true)
  }

  private var title: some View {
    Text(todo.title)
      .font(.system(size: 16, weight: todo.done ? .regular : .medium))
      .foregroundStyle(todo.done ? Palette.dim : Palette.text)
      .strikethrough(todo.done, color: Palette.dim)
      .lineLimit(1)
      .frame(minHeight: Self.titleLine)
      .help(todo.title)
  }

  @ViewBuilder private var due: some View {
    if let words = todo.dueWords, let at = todo.due {
      HStack(spacing: Space.xxs) {
        Image(systemName: "calendar")
        Text(Self.moment(words, at))
      }
      .font(.system(size: 12))
      .foregroundStyle(todo.overdue ? Palette.yellow : Palette.muted)
      .lineLimit(1)
      .fixedSize()
      .padding(.horizontal, Space.xxs)
    }
  }

  @ViewBuilder private func start(_ work: TodoWork?) -> some View {
    switch work?.state {
    case TodoFilter.State.inProgress.rawValue, TodoFilter.State.needsYou.rawValue:
      progress(work)
    case "unknown":
      TodoChip("Unknown")
    default:
      Button("Start chat", systemImage: "play") { Task { await startChat() } }
        .buttonStyle(BoardButtonStyle(prominent: true, height: 30))
        .help("Start a chat that works on this todo")
    }
  }

  @ViewBuilder private func progress(_ work: TodoWork?) -> some View {
    let needsYou = work?.state == TodoFilter.State.needsYou.rawValue
    let words = needsYou ? "Needs you" : "Working"
    let chat = app.dashboard?.conversations.first { $0.key == work?.key }
    let there = work?.on.flatMap { URL(string: $0)?.host() ?? $0 }

    TodoChip(
      there.map { "\(words) on \($0)" } ?? words, tone: needsYou ? .warning : .accent,
      action: there == nil ? work?.key.map { key in { app.show([.conversation(key)]) } } : nil
    ) {
      StatusIcon(status: chat?.status ?? (needsYou ? .waiting : .running)).chipMark()
    }
  }

  @ViewBuilder private func chips(working: String?) -> some View {
    let keys = Set(todo.conversationKeys ?? []).subtracting(working.map { [$0] } ?? [])
    let linked = app.dashboard?.conversations.filter { keys.contains($0.key) } ?? []
    let links = todo.urls?.count ?? 0
    let answered = linked.allSatisfy { $0.status == .waiting || $0.status == .completed }

    if let ticket = todo.ticket {
      TodoChip(ticket, mono: true, tint: Palette.blue) { Image("Brand-Jira").resizable().scaledToFit() }
    }

    if let path = todo.project {
      let project = app.dashboard?.projects?.first { $0.path == path }

      TodoChip(project?.name ?? ProjectGroups.repositoryName(path)) {
        if let project { ProjectIcon(project: project, size: 14) } else { Image(systemName: "folder") }
      }
    }

    if let repeating { TodoChip(repeating) { Image(systemName: "repeat") } }

    ForEach(linked) { chat in
      TodoChip(chat.summary, action: { app.show([.conversation(chat.key)]) }) {
        StatusIcon(status: chat.status, question: chat.status == .waiting).chipMark()
      }
      .help("Open \(chat.summary)")
    }

    ForEach(runs) { cron in
      if let next = cron.nextRun {
        TodoChip("Next \(Self.moment(next.formatted(.dateTime.month(.abbreviated).day()), next))") {
          Image(systemName: "clock")
        }
        .help(cron.title)
      }
    }

    if links > 0 { TodoChip(links == 1 ? "1 link" : "\(links) links") { Image(systemName: "link") } }

    if !todo.done, working == nil, !linked.isEmpty, answered {
      TodoChip(
        "Done? Check it off", tone: .accent, action: { app.toggle(todo) }, lead: { Image(systemName: "checkmark") })
    }
  }

  private static func moment(_ day: String, _ at: Date) -> String {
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

  private func startChat() async {
    guard let started = await app.attempt("Couldn't start the todo", { [todo] in try await $0.start(todo) }) ?? nil
    else { return }

    await app.openStarted(started)
  }
}

private struct TitleAndChips: Layout {
  private static let least: CGFloat = 144
  // oxlint-disable-next-line visor/comments -- Layout runs off the main actor in Swift 6
  /// The layout, run off the main actor, can't read `Space`.
  private static let gap: CGFloat = 12
  private static let lineGap: CGFloat = 4

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let frames = place(subviews, width: proposal.width)

    return CGSize(width: proposal.width ?? frames.map(\.maxX).max() ?? 0, height: frames.map(\.maxY).max() ?? 0)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    for (subview, frame) in zip(subviews, place(subviews, width: bounds.width)) {
      subview.place(at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY), proposal: .init(frame.size))
    }
  }

  private func place(_ subviews: Subviews, width: CGFloat?) -> [CGRect] {
    guard let first = subviews.first, let last = subviews.last, subviews.count == 2 else { return [] }

    let title = first.sizeThatFits(.unspecified)
    let chips = last.sizeThatFits(.unspecified)
    let width = width ?? title.width + Self.gap + chips.width

    if chips.width == 0 {
      return [CGRect(x: 0, y: 0, width: min(title.width, width), height: title.height), .zero]
    }

    if Self.least + Self.gap + chips.width <= width {
      let height = max(title.height, chips.height)
      let room = width - Self.gap - chips.width

      return [
        CGRect(x: 0, y: (height - title.height) / 2, width: min(title.width, room), height: title.height),
        CGRect(x: width - chips.width, y: (height - chips.height) / 2, width: chips.width, height: chips.height),
      ]
    }

    let wrapped = last.sizeThatFits(ProposedViewSize(width: width, height: nil))

    return [
      CGRect(x: 0, y: 0, width: min(title.width, width), height: title.height),
      CGRect(x: 0, y: title.height + Self.lineGap, width: wrapped.width, height: wrapped.height),
    ]
  }
}

private struct TodoChip<Lead: View>: View {
  enum Tone { case plain, accent, warning }

  let text: String
  var tone = Tone.plain
  var mono = false
  var tint: Color?
  var action: (() -> Void)?
  let lead: Lead
  @State private var hovering = false

  init(
    _ text: String, tone: Tone = .plain, mono: Bool = false, tint: Color? = nil, action: (() -> Void)? = nil,
    @ViewBuilder lead: () -> Lead
  ) {
    self.text = text
    self.tone = tone
    self.mono = mono
    self.tint = tint
    self.action = action
    self.lead = lead()
  }

  var body: some View {
    if let action {
      Button(action: action) { pill }.buttonStyle(.plain).onHover { hovering = $0 }
    } else {
      pill
    }
  }

  private var pill: some View {
    HStack(spacing: Space.xxs) {
      lead.frame(width: 14, height: 14)
      Text(text).font(mono ? .mono(12) : .system(size: 12)).lineLimit(1).frame(maxWidth: 190, alignment: .leading)
        .fixedSize()
    }
    .foregroundStyle(color)
    .padding(.horizontal, Space.xs)
    .frame(height: 24)
    .background(tone == .accent ? Palette.accentSoft : WindowLayer.sidebar, in: .capsule)
    .overlay { Capsule().strokeBorder(border) }
    .animation(DeskMotion.hover, value: hovering)
  }

  private var color: Color {
    switch tone {
    case .accent: Palette.accent
    case .warning: Palette.yellow
    case .plain: tint ?? (hovering ? Palette.text : Palette.muted)
    }
  }

  private var border: Color {
    switch tone {
    case .accent: Palette.accent.opacity(0.35)
    case .warning: Palette.yellow.opacity(0.35)
    case .plain: hovering ? Palette.text.opacity(0.3) : Palette.border
    }
  }
}

extension TodoChip where Lead == EmptyView {
  init(_ text: String) { self.init(text) { EmptyView() } }
}

extension StatusIcon {
  fileprivate func chipMark() -> some View { scaleEffect(0.7).frame(width: 14, height: 14) }
}
