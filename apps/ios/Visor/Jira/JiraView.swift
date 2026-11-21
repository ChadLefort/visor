import SwiftUI
import VisorKit

/// The Jira board, as the web's: the board's columns side by side, each a stack of its issues' cards,
/// sub-tasks that left their parent's column as cards of their own, and the backlog hidden until asked.
/// A card drags to another column to move the issue there, or moves from its menu. A picker narrows it
/// to one column, to the owner's issues or to another saved board, and searching Jira finds issues
/// across the board's projects.
struct JiraView: View {
  @Environment(AppModel.self) private var app
  @AppStorage(AppPreferences.jiraBoard) private var chosen = 0
  @AppStorage(AppPreferences.jiraBacklog) private var showsBacklog = false
  @State private var reading = Resource<Board>()
  @State private var filter = ""
  @State private var column: String?
  @State private var mine = false
  @State private var results: [JiraIssue]?
  @State private var searching = false
  @State private var moving: JiraIssue?
  @State private var drag = BoardDrag()
  @State private var place = ScrollPosition()
  /// How far the board is scrolled and how far apart its columns start, to snap back to one.
  @State private var scrolled = BoardScroll()

  private var board: JiraBoard? { boards?.board(chosen == 0 ? nil : chosen) }

  var body: some View {
    content
      .background(Palette.bg)
      .navigationTitle("Jira")
      .navigationSubtitle(board?.name ?? "")
      .toolbarTitleDisplayMode(.inline)
      .searchable(text: $filter, prompt: "Filter, or search Jira")
      .onSubmit(of: .search) { Task { await search() } }
      .onChange(of: filter) { if filter.isEmpty { results = nil } }
      .toolbar { ToolbarItem(placement: .topBarTrailing) { filters } }
      .paletteButton()
      .overlay { overlay }
      .task(id: chosen) { await load() }
      .sheet(item: $moving) { issue in
        JiraMoveSheet(key: issue.key, status: issue.status, board: board) { await load() }
      }
      .confirmationDialog(
        drag.choice.map { "Move \($0.issue.key) to" } ?? "", isPresented: drag.choosing, titleVisibility: .visible,
        presenting: drag.choice
      ) { choice in
        ForEach(choice.moves) { move in
          Button(move.status) { Task { await take(move, for: choice.issue, noting: choice.column) } }
        }
      }
      .sensoryFeedback(.impact(weight: .medium), trigger: drag.lifted) { _, lifted in lifted != nil }
      .sensoryFeedback(.success, trigger: drag.dropped)
      .sensoryFeedback(.error, trigger: drag.refused)
  }

  @ViewBuilder
  private var content: some View {
    if searching || results != nil {
      List { searchSection }.scrollContentBackground(.hidden)
    } else if let board, issues != nil {
      columns(board)
    } else {
      Color.clear
    }
  }

  // Each column a little narrower than the screen, so the next one shows at the edge, and a swipe
  // lands on a column's start.
  private func columns(_ board: JiraBoard) -> some View {
    let cards = cards(board)

    return ScrollView(.horizontal) {
      HStack(alignment: .top, spacing: 12) {
        ForEach(shownColumns(board, cards: cards), id: \.name) { item in
          JiraColumn(
            column: item, board: board, drag: drag,
            onMove: { moving = $0 },
            onLift: { lift($0) },
            onDrop: { keys in drop(keys, on: item.name, cards: cards, board: board) },
            onRefresh: { await load() }
          )
          .containerRelativeFrame([.horizontal, .vertical]) { length, axis in
            axis == .horizontal ? BoardScroll.width(length) : length
          }
        }
      }
      .scrollTargetLayout()
    }
    .scrollTargetBehavior(.viewAligned)
    .contentMargins(.horizontal, 16, for: .scrollContent)
    .contentMargins(.vertical, 8, for: .scrollContent)
    .scrollIndicators(.hidden)
    // Held at the edge, the board races past columns under a carried card, so every column is a
    // target here too.
    .overlay(alignment: .bottom) {
      if drag.lifted != nil {
        DropStrip(columns: shownColumns(board, cards: cards), board: board, drag: drag) { column, keys in
          drop(keys, on: column, cards: cards, board: board, reveal: true)
        }
        .transition(.move(edge: .bottom).combined(with: .opacity))
      }
    }
    .animation(.snappy, value: drag.lifted == nil)
    .scrollPosition($place)
    .onScrollGeometryChange(for: BoardScroll.self) {
      BoardScroll($0)
    } action: {
      scrolled = $1
    }
    // A card held at the edge scrolls the board on, which can leave it between columns. A drop
    // settles the board itself.
    .onChange(of: drag.lifted == nil) { _, ended in
      if ended, !drag.landing { withAnimation(.snappy) { place.scrollTo(x: scrolled.nearest) } }
    }
  }

  /// Every card the board can show, with the moves still on their way to Jira laid over them.
  private func cards(_ board: JiraBoard) -> [JiraIssue] {
    let issues = drag.pending(issues ?? [])

    return issues + board.subtaskCards(issues: issues, subtasks: drag.pending(subtasks))
  }

  private func shownColumns(_ board: JiraBoard, cards: [JiraIssue]) -> [JiraColumn.Shown] {
    let typed = filter.trimmingCharacters(in: .whitespaces)
    let hidden = showsBacklog ? nil : board.backlogColumn
    let shown = cards.filter { issue in
      (!mine || issue.mine == true)
        && (typed.isEmpty
          || "\(issue.key) \(issue.parent?.key ?? "") \(issue.summary)".localizedStandardContains(typed))
    }

    // Every column stays while filtering, as the web's do, so each is still somewhere to drop a card.
    return board.shownColumns.compactMap { item in
      guard item.name != hidden, column == nil || column == item.name else { return nil }

      return JiraColumn.Shown(
        name: item.name, lanes: item.lanes, issues: shown.filter { board.column(of: $0) == item.name })
    }
  }

  private var backlogCount: Int {
    guard let board, let backlog = board.backlogColumn else { return 0 }

    return cards(board).count { board.column(of: $0) == backlog }
  }

  private var filters: some View {
    Menu {
      if let board {
        Picker("Column", selection: $column) {
          Label("All columns", systemImage: "rectangle.split.3x1").tag(String?.none)

          ForEach(board.shownColumns, id: \.name) { item in
            Text(item.name).tag(String?.some(item.name))
          }
        }
        .pickerStyle(.menu)

        Toggle("Assigned to me", systemImage: "person.crop.circle", isOn: $mine)

        if board.backlogColumn != nil {
          Toggle("Show the backlog (\(backlogCount))", systemImage: "tray", isOn: $showsBacklog)
        }
      }

      if let boards, boards.boards.count > 1 {
        Picker("Board", selection: $chosen) {
          ForEach(boards.boards, id: \.id) { item in
            Text(item.name).tag(item.id == boards.boards.first?.id ? 0 : item.id ?? 0)
          }
        }
        .pickerStyle(.menu)
      }
    } label: {
      Label(
        "Filter",
        systemImage: column != nil || mine
          ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease.circle")
    }
    .accessibilityIdentifier("jira-filters")
  }

  @ViewBuilder
  private var searchSection: some View {
    Section("Search Jira") {
      if searching {
        HStack {
          ProgressView()
          Text("Searching…").foregroundStyle(Palette.dim)
        }
      } else if let results, results.isEmpty {
        Text("No issues match “\(filter)”.").foregroundStyle(Palette.dim)
      } else {
        ForEach(results ?? []) { issue in
          NavigationLink(value: Route.jiraIssue(issue.key)) {
            JiraIssueRow(
              issue: issue, stage: board?.stage(status: issue.status, category: issue.statusCategory) ?? "new",
              showsStatus: true)
          }
        }
      }
    }
    .listRowBackground(Palette.panel)
  }

  private func search() async {
    let typed = filter.trimmingCharacters(in: .whitespaces)

    guard !typed.isEmpty else { return }

    searching = true

    defer { searching = false }

    let found = await app.attempt("Couldn't search Jira") {
      try await $0.get(VisorClient.path("/api/jira/issues/search", ["q": typed]), as: [JiraIssue].self)
    }

    if let found { results = found }
  }

  @ViewBuilder
  private var overlay: some View {
    if issues == nil {
      ResourceStatus(resource: reading, failure: "Can't read Jira")
    } else if let board, results == nil, !searching,
      shownColumns(board, cards: cards(board)).allSatisfy(\.issues.isEmpty)
    {
      ContentUnavailableView(
        "Nothing here", systemImage: "rectangle.split.3x1",
        description: Text(
          filter.isEmpty && !mine ? "The board has no issues to show." : "Nothing on the board matches."))
    }
  }

  // MARK: Moving cards

  /// A card lifted: reads where it can go while it's carried, so the columns can say before it lands.
  private func lift(_ issue: JiraIssue?) {
    drag.lifted = issue

    guard let issue, drag.transitions(of: issue) == nil, let client = app.client else { return }

    Task { _ = try? await drag.read(issue, client) }
  }

  // Drag data can come from anywhere, so only a single key of a card on this board is taken. A card
  // dropped on the strip brings its column into view, to show where it went or why it didn't.
  private func drop(_ keys: [String], on column: String, cards: [JiraIssue], board: JiraBoard, reveal: Bool = false) {
    guard keys.count == 1, let issue = cards.first(where: { $0.key == keys.first }), let client = app.client else {
      return
    }

    let names = shownColumns(board, cards: cards).map(\.name)
    let index = names.firstIndex(of: column)
    // The board rests on the dropped-on column when the strip revealed it, else on the nearest one,
    // and what the drop has to say goes there, where it can be read.
    let settle = { (revealed: Bool) -> String in
      let at = revealed ? index : names.indices.contains(scrolled.nearestIndex) ? scrolled.nearestIndex : nil

      withAnimation(.snappy) { place.scrollTo(x: at.map(scrolled.start) ?? scrolled.nearest) }

      return at.map { names[$0] } ?? column
    }

    drag.landing = true
    // The card's own view may leave its column before its drag says it ended.
    drag.lifted = nil

    Task {
      defer { drag.landing = false }

      let transitions: [JiraTransition]

      do {
        transitions = try await drag.read(issue, client)
      } catch {
        drag.refuse(settle(false), "Couldn't read where \(issue.key) can move: \(error.localizedDescription)")

        return
      }

      let outcome = board.drop(issue, on: column, transitions: transitions)
      let noted = settle(reveal && outcome != .stays)

      switch outcome {
      case .stays: break
      case .unreachable: drag.refuse(noted, "Jira has no move from \(issue.status) to \(column).")
      case .move(let move): await take(move, for: issue, noting: noted)
      case .choose(let moves):
        // A dialog doesn't open while the drop is still settling.
        for _ in 0..<10 where drag.carrying { try? await Task.sleep(for: .milliseconds(100)) }

        drag.choice = .init(issue: issue, column: noted, moves: moves)
      }
    }
  }

  /// Moves the issue with the transition, showing it in its new column straight away. A move Jira
  /// refuses puts the card back where it was and says why on `column`.
  private func take(_ move: JiraTransition, for issue: JiraIssue, noting column: String) async {
    guard let client = app.client else { return }

    drag.notices[column] = nil
    drag.moves[issue.key] = move
    drag.dropped += 1

    do {
      try await client.send("/api/jira/issues/\(VisorClient.escape(issue.key))/transitions", ["id": move.id])
    } catch is CancellationError {
    } catch let error as URLError where error.code == .cancelled {
    } catch {
      drag.refuse(column, "Couldn't move \(issue.key) to \(move.status): \(error.localizedDescription)")
    }

    drag.forget(issue)
    await load()
    drag.moves[issue.key] = nil
  }

  // MARK: Reading

  /// The saved boards, and the chosen one's issues and the sub-tasks that left their parents' columns.
  private struct Board {
    let boards: JiraBoards
    let issues: [JiraIssue]
    let subtasks: [JiraIssue]
  }

  private var boards: JiraBoards? { reading.value?.boards }
  private var issues: [JiraIssue]? { reading.value?.issues }
  private var subtasks: [JiraIssue] { reading.value?.subtasks ?? [] }

  private func load() async {
    await reading.load(app.client) { client in
      let saved = try await client.get("/api/settings", as: JiraBoards.self)
      let board = saved.board(chosen == 0 ? nil : chosen)
      // The default board reads without naming it, as the web asks for it.
      let named = board.flatMap { $0.id == saved.boards.first?.id ? nil : $0.id }
      let query = { (base: String) in named.map { VisorClient.path(base, ["board": String($0)]) } ?? base }
      let issuesPath = query("/api/jira/issues/board")
      let subtasksPath = query("/api/jira/issues/board/subtasks")

      async let read = client.get(issuesPath, as: [JiraIssue].self)
      async let parts = client.get(subtasksPath, as: [JiraIssue].self)
      let issues = try await read

      // The board shows without its loose sub-tasks when those don't read.
      return Board(boards: saved, issues: issues, subtasks: (try? await parts) ?? [])
    }
  }
}

/// Where the board is scrolled, in the scroll view's own offsets, and the columns' pitch.
private struct BoardScroll: Equatable {
  var offset: CGFloat = 0
  var inset: CGFloat = 0
  var pitch: CGFloat = 1

  /// A column's width: a little narrower than the board, so the next one shows at its edge.
  static func width(_ board: CGFloat) -> CGFloat { min(board - 56, 420) }

  init() {}

  init(_ geometry: ScrollGeometry) {
    offset = geometry.contentOffset.x
    inset = geometry.contentInsets.leading
    pitch = Self.width(geometry.containerSize.width) + 12
  }

  /// The offset that puts a column's start where a swipe would have left it.
  func start(of column: Int) -> CGFloat { CGFloat(column) * pitch - inset }

  /// The column nearest where the board is, and its start.
  var nearestIndex: Int { max(0, Int(((offset + inset) / pitch).rounded())) }
  var nearest: CGFloat { start(of: nearestIndex) }
}

/// A drag across the board: the card being carried, where each card can move, the moves on their way
/// to Jira, and what a column says about a drop it couldn't take.
@Observable
final class BoardDrag {
  struct Choice {
    let issue: JiraIssue
    let column: String
    let moves: [JiraTransition]
  }

  var lifted: JiraIssue?
  /// A drop is being worked out, so the board stays where it puts it.
  var landing = false
  /// The system's drag session is still going, settling a drop included.
  var carrying = false
  var choice: Choice?
  /// The moves sent to Jira and not yet read back, by issue key.
  var moves: [String: JiraTransition] = [:]
  var notices: [String: String] = [:]
  var dropped = 0
  var refused = 0
  /// Each card's transitions, by its key and the status they were read from.
  private var reads: [String: [JiraTransition]] = [:]

  var choosing: Binding<Bool> {
    Binding {
      self.choice != nil
    } set: {
      if !$0 { self.choice = nil }
    }
  }

  func pending(_ issues: [JiraIssue]) -> [JiraIssue] {
    issues.map { issue in
      moves[issue.key].map { issue.moved(to: $0.status, category: $0.statusCategory) } ?? issue
    }
  }

  func transitions(of issue: JiraIssue) -> [JiraTransition]? { reads["\(issue.key) \(issue.status)"] }

  func read(_ issue: JiraIssue, _ client: VisorClient) async throws -> [JiraTransition] {
    if let known = transitions(of: issue) { return known }

    let read = try await client.get(
      "/api/jira/issues/\(VisorClient.escape(issue.key))/transitions", as: [JiraTransition].self)

    reads["\(issue.key) \(issue.status)"] = read

    return read
  }

  /// Once an issue moves, what it can reach from its new status is read afresh.
  func forget(_ issue: JiraIssue) {
    reads = reads.filter { !$0.key.hasPrefix("\(issue.key) ") }
  }

  func refuse(_ column: String, _ notice: String) {
    notices[column] = notice
    refused += 1
  }

  /// While a card is carried, the column's statuses it can reach; none means it can't land there.
  func reachable(_ column: String, on board: JiraBoard) -> [String]? {
    guard let lifted else { return nil }

    return board.reachable(lifted, in: column, transitions: transitions(of: lifted))
  }

  /// Whether the carried card can't land in the column: no transition leads there from its status.
  func refuses(_ column: String, on board: JiraBoard) -> Bool {
    guard let lifted, let reachable = reachable(column, on: board) else { return false }

    return reachable.isEmpty && board.column(of: lifted) != column
  }
}

/// A column as somewhere to drop a card: it takes one carried card's key, and turns a card it can't
/// take away before it lands, so the card goes back.
private struct ColumnDrop: ViewModifier {
  let column: String
  let board: JiraBoard
  let drag: BoardDrag
  @Binding var targeted: Bool
  let onDrop: ([String]) -> Void

  func body(content: Content) -> some View {
    let refuses = drag.refuses(column, on: board)

    content
      .dropDestination(for: String.self) { keys, _ in onDrop(keys) }
      .dropConfiguration { _ in DropConfiguration(operation: refuses ? .forbidden : .move) }
      .onDropSessionUpdated { session in
        switch session.phase {
        case .entering, .active: targeted = true
        default: targeted = false
        }
      }
      // A drag that ends somewhere else never says it left.
      .onChange(of: drag.lifted == nil) { if drag.lifted == nil { targeted = false } }
  }
}

/// Every column as a target while a card is carried, over the board's foot, so one off screen is
/// as near as the next.
private struct DropStrip: View {
  let columns: [JiraColumn.Shown]
  let board: JiraBoard
  let drag: BoardDrag
  let onDrop: (String, [String]) -> Void

  var body: some View {
    LazyVGrid(columns: [GridItem(.adaptive(minimum: 108), spacing: 8)], spacing: 8) {
      ForEach(columns, id: \.name) { column in
        Target(column: column, board: board, drag: drag) { onDrop(column.name, $0) }
      }
    }
    .padding(10)
    .glassEffect(.regular, in: .rect(cornerRadius: 24))
    .padding(.horizontal, 16)
    .padding(.bottom, 12)
  }

  private struct Target: View {
    let column: JiraColumn.Shown
    let board: JiraBoard
    let drag: BoardDrag
    let onDrop: ([String]) -> Void
    @State private var targeted = false

    var body: some View {
      let refuses = drag.refuses(column.name, on: board)
      let stage = column.lanes.first.map { board.stage(status: $0.name, category: nil) } ?? "new"

      HStack(spacing: 6) {
        Image(systemName: refuses ? "nosign" : "circle.fill")
          .font(.system(size: refuses ? 11 : 7))
          .foregroundStyle(refuses ? Palette.dim : Palette.stage(stage))
        Text(column.name).lineLimit(1).minimumScaleFactor(0.8)
      }
      .font(.footnote.weight(.medium))
      .foregroundStyle(refuses ? Palette.dim : Palette.text)
      .frame(maxWidth: .infinity, minHeight: 44)
      .padding(.horizontal, 8)
      .background(targeted && !refuses ? Palette.accentSoft : Palette.panel.opacity(0.6), in: .capsule)
      .overlay { Capsule().strokeBorder(targeted && !refuses ? Palette.accent : Palette.borderSubtle) }
      .modifier(ColumnDrop(column: column.name, board: board, drag: drag, targeted: $targeted, onDrop: onDrop))
      .accessibilityElement(children: .combine)
      .accessibilityIdentifier("jira-drop-\(column.name)")
    }
  }
}

/// One board column: its name, how many it holds and its first status's colour on top, its cards
/// scrolling under them, and while a card is carried, whether it can land here.
private struct JiraColumn: View {
  struct Shown {
    let name: String
    let lanes: [JiraBoard.Lane]
    let issues: [JiraIssue]
  }

  let column: Shown
  let board: JiraBoard
  let drag: BoardDrag
  let onMove: (JiraIssue) -> Void
  let onLift: (JiraIssue?) -> Void
  let onDrop: ([String]) -> Void
  let onRefresh: () async -> Void
  @State private var targeted = false

  private var reachable: [String]? { drag.reachable(column.name, on: board) }
  private var refuses: Bool { drag.refuses(column.name, on: board) }

  var body: some View {
    VStack(spacing: 0) {
      header

      ScrollView {
        LazyVStack(spacing: 8) {
          if let notice = drag.notices[column.name] {
            Notice(text: notice) { drag.notices[column.name] = nil }
          }

          ForEach(column.issues) { issue in
            card(issue)
          }

          if column.issues.isEmpty {
            Text("Nothing here").font(.subheadline).foregroundStyle(Palette.dim).padding(.vertical, 24)
          }
        }
        .padding(.horizontal, 10)
        .padding(.bottom, 12)
      }
      .refreshable { await onRefresh() }
    }
    .background(targeted && !refuses ? Palette.active : Palette.panelDark, in: .rect(cornerRadius: 14))
    .overlay {
      RoundedRectangle(cornerRadius: 14)
        .strokeBorder(targeted && !refuses ? Palette.accent : Palette.borderSubtle, lineWidth: targeted ? 2 : 1)
    }
    .opacity(refuses ? 0.55 : 1)
    .modifier(ColumnDrop(column: column.name, board: board, drag: drag, targeted: $targeted, onDrop: onDrop))
    .accessibilityElement(children: .contain)
    .accessibilityLabel("\(column.name), \(column.issues.count) issues")
    .accessibilityIdentifier("jira-column-\(column.name)")
  }

  // Sticky above the cards, and while a card is carried, where it would go or why it can't.
  private var header: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 8) {
        Circle().fill(Palette.stage(stage(column.lanes.first?.name))).frame(width: 8, height: 8)
        Text(column.name).font(.headline).foregroundStyle(Palette.text).lineLimit(1)
        Text("\(column.issues.count)").font(.subheadline.monospacedDigit()).foregroundStyle(Palette.dim)
        Spacer(minLength: 0)
      }

      if let issue = drag.lifted, let reachable {
        Group {
          if refuses {
            Label("No move from \(issue.status)", systemImage: "nosign")
          } else if !reachable.isEmpty {
            Label(reachable.joined(separator: " or "), systemImage: "arrow.down.to.line")
          }
        }
        .font(.caption)
        .foregroundStyle(refuses ? Palette.dim : Palette.accent)
        .lineLimit(2)
      }
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 12)
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }

  private func card(_ issue: JiraIssue) -> some View {
    NavigationLink(value: Route.jiraIssue(issue.key)) {
      JiraCard(
        issue: issue, stage: stage(issue.status, issue.statusCategory),
        // A card in any status but its column's first says which, as the web's does.
        chip: column.lanes.first.map { !board.holds($0, status: issue.status, statusId: issue.statusId) } ?? false)
    }
    .buttonStyle(.plain)
    .opacity(drag.lifted?.key == issue.key ? 0.4 : 1)
    .draggable(issue.key)
    .onDragSessionUpdated { session in
      switch session.phase {
      case .initial, .active:
        drag.carrying = true

        if drag.lifted?.key != issue.key { onLift(issue) }
      // Not while it's ending: the drop lands after that, where the board still is.
      case .ended, .dataTransferCompleted:
        drag.carrying = false

        if drag.lifted?.key == issue.key { onLift(nil) }
      default: break
      }
    }
    .contextMenu {
      Button("Move to…", systemImage: "arrow.right.circle") { onMove(issue) }
    }
    .accessibilityAction(named: "Move to…") { onMove(issue) }
  }

  private func stage(_ status: String?, _ category: String? = nil) -> String {
    status.map { board.stage(status: $0, category: category) } ?? "new"
  }
}

/// Why a drop on the column didn't move the card, until it's let go.
private struct Notice: View {
  let text: String
  let onDismiss: () -> Void

  var body: some View {
    HStack(alignment: .top, spacing: 8) {
      Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Palette.red)
      Text(text).font(.footnote).foregroundStyle(Palette.text).frame(maxWidth: .infinity, alignment: .leading)
      Button("Dismiss", systemImage: "xmark", action: onDismiss)
        .labelStyle(.iconOnly).font(.footnote.weight(.semibold)).foregroundStyle(Palette.dim)
    }
    .padding(10)
    .background(Palette.red.opacity(0.12), in: .rect(cornerRadius: 10))
  }
}

/// An issue's card, as the web's: its key, and its status where that isn't its column's first, the
/// issue it's a sub-task of, its summary and sub-tasks done, then who has it, its type and priority.
private struct JiraCard: View {
  let issue: JiraIssue
  let stage: String
  let chip: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        Text(issue.key).font(.mono(12, weight: .medium)).foregroundStyle(Palette.dim)

        if chip {
          HStack(spacing: 4) {
            Circle().fill(Palette.stage(stage)).frame(width: 6, height: 6)
            Text(issue.status)
          }
          .font(.caption2.weight(.medium))
          .foregroundStyle(Palette.stage(stage).mix(with: Palette.text, by: 0.3))
          .padding(.horizontal, 6)
          .padding(.vertical, 2)
          .background(Palette.stage(stage).opacity(0.14), in: .capsule)
        }
      }

      if let parent = issue.parent {
        Text("Sub-task of \(Text(parent.key).font(.mono(11)).foregroundStyle(Palette.text)) \(parent.summary)")
          .font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
      }

      Text(issue.summary).font(.subheadline.weight(.medium)).foregroundStyle(Palette.text)
        .multilineTextAlignment(.leading)

      if let progress = issue.subtaskCount, progress.total > 0 {
        Label(
          "\(progress.done) of \(progress.total) \(progress.total == 1 ? "sub-task" : "sub-tasks") done",
          systemImage: "checklist"
        )
        .font(.caption).foregroundStyle(Palette.dim)
      }

      HStack(spacing: 6) {
        if let assignee = issue.assignee {
          PersonPhoto(name: assignee.name, photo: assignee.avatar, source: "jira", size: 20)
        } else {
          Image(systemName: "person.crop.circle.dashed").font(.system(size: 17))
        }

        Text(issue.assignee?.name ?? "Unassigned").lineLimit(1)

        Spacer(minLength: 4)

        Text(issue.type).lineLimit(1)
        Text("·")
        Text(issue.priority).lineLimit(1)
      }
      .font(.caption)
      .foregroundStyle(Palette.dim)
    }
    .padding(12)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.panel, in: .rect(cornerRadius: 10))
    .overlay {
      RoundedRectangle(cornerRadius: 10)
        .strokeBorder(issue.mine == true ? Palette.accent.opacity(0.45) : Palette.border)
    }
    .contentShape(.dragPreview, .rect(cornerRadius: 10))
    .contentShape(.contextMenuPreview, .rect(cornerRadius: 10))
    .accessibilityElement(children: .combine)
  }
}

/// An issue as the board lists it: its key, summary, assignee and type, and its status where the
/// list isn't already grouped by it.
struct JiraIssueRow: View {
  let issue: JiraIssue
  let stage: String
  var showsStatus = false

  var body: some View {
    VStack(alignment: .leading, spacing: 5) {
      HStack(spacing: 6) {
        Text(issue.key).font(.mono(13, weight: .medium)).foregroundStyle(Palette.stage(stage))

        if let parent = issue.parent {
          Text("in \(parent.key)").font(.mono(12)).foregroundStyle(Palette.dim)
        }

        Spacer(minLength: 4)

        if let progress = issue.subtaskCount, progress.total > 0 {
          Label("\(progress.done)/\(progress.total)", systemImage: "checklist")
            .font(.caption.monospacedDigit()).foregroundStyle(Palette.dim)
        }
      }

      Text(issue.summary).foregroundStyle(Palette.text).lineLimit(2)

      HStack(spacing: 6) {
        if let assignee = issue.assignee {
          PersonPhoto(name: assignee.name, photo: assignee.avatar, source: "jira", size: 18)
        } else {
          Image(systemName: "person.crop.circle.dashed").font(.system(size: 16))
        }
        Text(issue.assignee.map { $0.name.split(separator: " ").first.map(String.init) ?? $0.name } ?? "Unassigned")
        Text("·")
        Text(issue.type)

        Spacer(minLength: 4)

        if showsStatus { StagePill(label: issue.status, stage: stage) }
      }
      .font(.caption)
      .foregroundStyle(Palette.dim)
      .lineLimit(1)
    }
    .padding(.vertical, 2)
  }
}

/// The statuses an issue's workflow can move it to from where it is, as the web's status menu lists
/// them; picking one moves it in Jira.
struct JiraMoveSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let key: String
  let status: String
  let board: JiraBoard?
  let onMoved: () async -> Void
  @State private var transitions = Resource<[JiraTransition]>()
  @State private var moving: String?

  var body: some View {
    NavigationStack {
      List {
        Section {
          ForEach((moves ?? []).filter { $0.status != status }) { move in
            Button {
              Task { await take(move) }
            } label: {
              HStack {
                StagePill(label: move.status, stage: stage(move.status, move.statusCategory))
                if move.name != move.status && move.name != "Move to \(move.status)" {
                  Text(move.name).font(.caption).foregroundStyle(Palette.dim)
                }
                Spacer()
                if moving == move.id { ProgressView() }
              }
            }
            .disabled(moving != nil)
          }
        } header: {
          HStack(spacing: 6) {
            Text("From")
            StagePill(label: status, stage: stage(status, nil))
          }
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .background(Palette.bg)
      .navigationTitle("Move \(key)")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
      .overlay {
        if moves?.allSatisfy({ $0.status == status }) == true {
          ContentUnavailableView("No other statuses from here", systemImage: "arrow.triangle.branch")
        } else {
          ResourceStatus(resource: transitions, failure: "Can't read where \(key) can move")
        }
      }
      .task {
        await transitions.load(app.client) {
          try await $0.get("/api/jira/issues/\(VisorClient.escape(key))/transitions", as: [JiraTransition].self)
        }
      }
    }
    .failureAlert()
    .presentationDetents([.medium, .large])
  }

  private var moves: [JiraTransition]? { transitions.value }

  private func stage(_ status: String, _ category: String?) -> String {
    board?.stage(status: status, category: category) ?? "new"
  }

  private func take(_ move: JiraTransition) async {
    moving = move.id

    defer { moving = nil }

    let moved: Void? = await app.attempt("Couldn't move \(key) to \(move.status)") {
      try await $0.send("/api/jira/issues/\(key)/transitions", ["id": move.id])
    }

    guard moved != nil else { return }

    await onMoved()
    dismiss()
  }
}
