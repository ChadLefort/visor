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
      .screenBackground()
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
