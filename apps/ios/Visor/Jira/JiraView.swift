import SwiftUI
import VisorKit

struct JiraView: View {
  @Environment(AppModel.self) private var app
  @AppStorage(AppPreferences.jiraBacklog) private var showsBacklog = false
  @State private var model = JiraBoardModel()
  @State private var reading = Resource<(issues: [JiraIssue], subtasks: [JiraIssue])>()
  @State private var filter = ""
  @State private var column: String?
  @State private var mine = false
  @State private var results: [JiraIssue]?
  @State private var searching = false
  @State private var moving: JiraIssue?
  @State private var place = ScrollPosition()
  @State private var scrolled = BoardScroll()

  private var board: JiraBoard? { model.board }
  private var boards: JiraBoards? { model.boards }
  private var drag: BoardDrag { model.drag }

  var body: some View {
    content
      .animation(.easeOut(duration: 0.25), value: board != nil && issues != nil)
      .screenBackground()
      .pageTitle("Jira", subtitle: board?.name ?? " ")
      .searchInBar("Filter, or search Jira", text: $filter)
      .onSubmit { Task { await search() } }
      .onChange(of: filter) { if filter.isEmpty { results = nil } }
      .toolbar { ToolbarItem(placement: .topBarTrailing) { filters } }
      .overlay { overlay }
      .task(id: model.choice) { await load() }
      .sheet(item: $moving) { issue in
        JiraMoveSheet(key: issue.key, status: issue.status, board: model) { await load() }
      }
      .confirmationDialog(
        drag.choice.map { "Move \($0.issue.key) to" } ?? "", isPresented: drag.choosing, titleVisibility: .visible,
        // Read here, not only in the binding, so the dialog opens once the drag stops carrying.
        presenting: drag.asking ? drag.choice : nil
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
      columns(board).transition(.opacity)
    } else if reading.problem == nil {
      GhostBoard().transition(.opacity)
    } else {
      Color.clear
    }
  }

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
          .containerRelativeFrame(.horizontal) { length, _ in BoardScroll.width(length) }
          .frame(maxHeight: .infinity)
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
        Picker(
          "Board",
          selection: Binding {
            board
          } set: {
            $0.map(model.choose)
          }
        ) {
          ForEach(boards.boards, id: \.id) { item in
            Text(item.name).tag(Optional(item))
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
              issue: issue, stage: model.stage(issue.status, issue.statusCategory),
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
      try await $0.searchJira(typed)
    }

    if let found { results = found }
  }

  @ViewBuilder
  private var overlay: some View {
    if issues == nil {
      ResourceStatus(resource: reading, failure: "Can't read Jira", ghosted: true)
    } else if let board, results == nil, !searching,
      shownColumns(board, cards: cards(board)).allSatisfy(\.issues.isEmpty)
    {
      ContentUnavailableView(
        "Nothing here", systemImage: "rectangle.split.3x1",
        description: Text(
          filter.isEmpty && !mine ? "The board has no issues to show." : "Nothing on the board matches."))
    }
  }

  private func lift(_ issue: JiraIssue) {
    guard drag.transitions(of: issue) == nil, let client = app.client else { return }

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
    let settle = { (revealed: Bool) -> String in
      let at = revealed ? index : names.indices.contains(scrolled.nearestIndex) ? scrolled.nearestIndex : nil

      withAnimation(.snappy) { place.scrollTo(x: at.map(scrolled.start) ?? scrolled.nearest) }

      return at.map { names[$0] } ?? column
    }

    drag.land()

    Task {
      defer { drag.landed() }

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
      case .choose(let moves): drag.choice = .init(issue: issue, column: noted, moves: moves)
      }
    }
  }

  private func take(_ move: JiraTransition, for issue: JiraIssue, noting column: String) async {
    guard let client = app.client else { return }

    drag.notices[column] = nil
    drag.moves[issue.key] = move
    drag.dropped += 1

    do {
      try await client.move(issue.key, by: move)
    } catch is CancellationError {
    } catch {
      drag.refuse(column, "Couldn't move \(issue.key) to \(move.status): \(error.localizedDescription)")
    }

    drag.forget(issue)
    await load()
    drag.moves[issue.key] = nil
  }

  private var issues: [JiraIssue]? { reading.value?.issues }
  private var subtasks: [JiraIssue] { reading.value?.subtasks ?? [] }

  private func load() async {
    await reading.load(app.client) { try await model.loadIssues($0) }
  }
}

private struct BoardScroll: Equatable {
  var offset: CGFloat = 0
  var inset: CGFloat = 0
  var pitch: CGFloat = 1

  static func width(_ board: CGFloat) -> CGFloat { min(board - 56, 420) }

  init() {}

  init(_ geometry: ScrollGeometry) {
    offset = geometry.contentOffset.x
    inset = geometry.contentInsets.leading
    pitch = Self.width(geometry.containerSize.width) + 12
  }

  func start(of column: Int) -> CGFloat { CGFloat(column) * pitch - inset }

  var nearestIndex: Int { max(0, Int(((offset + inset) / pitch).rounded())) }
  var nearest: CGFloat { start(of: nearestIndex) }
}

private struct GhostBoard: View {
  var body: some View {
    GeometryReader { geometry in
      HStack(alignment: .top, spacing: 12) {
        ForEach(0..<2, id: \.self) { column in
          VStack(spacing: 0) {
            HStack(spacing: 8) {
              Circle().fill(Palette.dim).frame(width: 8, height: 8)
              Text(GhostSamples.line(column)).font(.headline).lineLimit(1).frame(maxWidth: 110, alignment: .leading)
              Spacer(minLength: 0)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .ghost(column * 5)

            VStack(spacing: 8) {
              ForEach(0..<4, id: \.self) { card in
                GhostCard(index: column * 4 + card)
                  .ghost(column * 5 + card + 1, label: column == 0 && card == 0 ? "Loading the board" : nil)
              }
            }
            .padding(.horizontal, 10)

            Spacer(minLength: 0)
          }
          .frame(width: BoardScroll.width(geometry.size.width - 32))
          .frame(maxHeight: .infinity)
          .background(Palette.panelDark, in: .rect(cornerRadius: 14))
          .overlay { RoundedRectangle(cornerRadius: 14).strokeBorder(Palette.borderSubtle) }
        }
      }
      .padding(.horizontal, 16)
      .padding(.vertical, 8)
    }
  }
}

private struct GhostCard: View {
  let index: Int

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text("AP-0000").font(.mono(12, weight: .medium))
      Text(GhostSamples.line(index) + " " + GhostSamples.line(index + 2)).font(.subheadline.weight(.medium))
        .lineLimit(2)

      HStack(spacing: 6) {
        Circle().fill(Palette.border).frame(width: 20, height: 20)
        Text(GhostSamples.line(index + 4)).lineLimit(1)
        Spacer(minLength: 4)
        Text("Story · Medium").lineLimit(1)
      }
      .font(.caption)
    }
    .padding(12)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.panel, in: .rect(cornerRadius: 10))
    .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.border) }
  }
}
