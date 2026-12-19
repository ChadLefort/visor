import SwiftUI
import VisorKit

struct JiraView: View {
  private enum Shown: String, CaseIterable {
    case board = "Board"
    case search = "Search"
  }

  @Environment(AppModel.self) private var app
  @AppStorage(JiraSettings.backlog) private var showsBacklog = false
  @AppStorage("jiraTab") private var shown = Shown.board
  @State private var page = JiraBoardPage()
  @State private var pickingBoard = false
  @State private var cursor: String?

  static let gap = Space.sm

  static func laneWidth(in width: CGFloat, count: Int) -> CGFloat {
    let count = CGFloat(max(count, 1))

    return max(DesktopLayout.shared.jiraColumn, (width - gap * (count - 1)) / count)
  }

  private var board: JiraBoard? { page.board }
  private var drag: BoardDrag { page.drag }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      VStack(spacing: DesktopPage.gap) {
        header
        controls
      }
      .padding(.horizontal, Space.lg)
      .padding(.top, DesktopPage.top)
      .padding(.bottom, DesktopPage.gap)

      content
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .pageTitle("Jira", subtitle: subtitle)
    .onChange(of: page.narrowing.text) { if page.narrowing.text.isEmpty { page.results = nil } }
    .overlay { overlay }
    .task { await page.load(app) }
    .confirmationDialog(
      drag.choice.map { "Move \($0.issue.key) to" } ?? "", isPresented: drag.choosing, titleVisibility: .visible,
      presenting: drag.asking ? drag.choice : nil
    ) { choice in
      ForEach(choice.moves) { move in
        Button(move.status) { Task { await page.take(move, for: choice.issue, noting: choice.column, app: app) } }
      }
    }
  }

  private var subtitle: String? {
    guard let board, page.issues != nil else { return nil }

    let count = page.onBoard(board, backlog: showsBacklog).count

    return count == 1 ? "1 ticket" : "\(count) tickets"
  }

  private var header: some View {
    PlaceHeader(mark: BrandMark.jira.image, tint: Palette.blue, title: "Jira") {
      Button {
        pickingBoard.toggle()
      } label: {
        HStack(spacing: Space.xs) {
          Text(board?.name ?? "Choose a board")

          Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
        }
        .font(.system(size: 13, weight: .medium))
        .foregroundStyle(Palette.text)
        .boardChip(open: pickingBoard)
      }
      .buttonStyle(.plain)
      .help("Choose a board")
      .popover(isPresented: $pickingBoard, arrowEdge: .bottom) {
        JiraBoardChooser(current: board?.id, saved: page.boards) { id in
          pickingBoard = false
          choose(id)
        } changed: {
          await page.load(app)
        }
      }
    } actions: {
      if shown == .search {
        PageSearch(prompt: "Search Jira, then press Return", text: $page.narrowing.text) {
          Task { await page.search(app) }
        }
      } else {
        PageSearch(prompt: "Filter tickets", text: $page.narrowing.text) {
          shown = .search
          Task { await page.search(app) }
        }
        .help("Filter the board, or press Return to search Jira")
      }

      RefreshButton { await page.load(app) }
    }
  }

  private func choose(_ id: Int) {
    page.column = nil
    page.model.choose(id)
    Task { await page.load(app) }
  }

  private var controls: some View {
    HStack(spacing: Space.sm) {
      DeskSegments(label: "Show", selection: $shown, choices: Shown.allCases.map { ($0, $0.rawValue) })

      if shown == .board { filters }

      if shown == .board, !people.isEmpty {
        Divider().frame(height: 20)
        PeopleFilter(people: people, chosen: $page.narrowing.people)
      }

      Spacer(minLength: 0)
    }
  }

  private var people: [JiraBoardFilter.Person] {
    guard let board else { return [] }

    return Array(
      page.narrowing.people(shown: page.onBoard(board, backlog: showsBacklog), all: page.cards(board)).prefix(8))
  }

  @ViewBuilder
  private var content: some View {
    if shown == .search {
      results
    } else if let board, page.issues != nil {
      let cards = page.cards(board)

      lanes(board, cards: cards, shown: page.shownColumns(board, cards: cards, backlog: showsBacklog))
    } else if page.reading.loading {
      JiraBoardGhost(drag: drag)
    }
  }

  private var runs: [String: String] {
    let runs = (app.dashboard?.conversations ?? []).filter { $0.isRun(of: $0.key) }

    return Dictionary(runs.map { ($0.key, $0.statusLine) }) { first, _ in first }
  }

  private func lanes(_ board: JiraBoard, cards: [JiraIssue], shown: [ShownJiraColumn]) -> some View {
    let linked = app.dashboard?.linkedTicketKeys ?? []
    let runs = runs

    return GeometryReader { geometry in
      let width = Self.laneWidth(in: geometry.size.width, count: shown.count)

      ScrollViewReader { proxy in
        ScrollView(.horizontal) {
          HStack(alignment: .top, spacing: Self.gap) {
            ForEach(shown, id: \.name) { item in
              JiraColumn(
                column: item, board: board, drag: drag, linked: linked, runs: runs, chosen: cursor,
                onOpen: { open($0.key) },
                model: page.model,
                onMoved: { await page.load(app) },
                onLift: { page.lift($0, app) },
                onDrop: { keys in
                  page.drop(keys, on: item.name, cards: cards, board: board, app: app) { _ in item.name }
                }
              )
              .frame(width: width)
              .frame(maxHeight: .infinity)
            }
          }
          .frame(height: geometry.size.height)
        }
        .scrollIndicators(.never)
        .focusable()
        .focusSection()
        .focusEffectDisabled()
        .onMoveCommand { direction in
          step(direction, in: shown)

          if let cursor { withAnimation(.snappy) { proxy.scrollTo(cursor) } }
        }
        .onKeyPress(.return) {
          guard let cursor else { return .ignored }

          open(cursor)

          return .handled
        }
      }
    }
    .jiraLanesRoom()
  }

  private func open(_ key: String) {
    cursor = key
    app.path.append(.jiraIssue(key))
  }

  private func step(_ direction: MoveCommandDirection, in columns: [ShownJiraColumn]) {
    let grid = columns.map { $0.issues.map(\.key) }

    guard let cursor, let column = grid.firstIndex(where: { $0.contains(cursor) }),
      let row = grid[column].firstIndex(of: cursor)
    else {
      self.cursor = grid.first { !$0.isEmpty }?.first

      return
    }

    let next: String?

    switch direction {
    case .up: next = grid[column][max(row - 1, 0)]
    case .down: next = grid[column][min(row + 1, grid[column].count - 1)]
    case .left, .right:
      let others = direction == .left ? Array(grid[..<column].reversed()) : Array(grid[(column + 1)...])

      next = others.first { !$0.isEmpty }.map { $0[min(row, $0.count - 1)] }
    @unknown default: next = nil
    }

    if let next { self.cursor = next }
  }

  private var filters: some View {
    let shown = board.map { page.onBoard($0, backlog: showsBacklog) } ?? []

    return JiraFilterMenu(
      board: board, filter: $page.narrowing, showsBacklog: $showsBacklog,
      backlogCount: page.backlogCount,
      types: page.narrowing.types(shown: shown))
  }

  private var results: some View {
    let linked = app.dashboard?.linkedTicketKeys ?? []

    return List(selection: $cursor) {
      Section {
        ListHeading(title: "Search Jira", count: page.results?.count, tint: nil).cardHeading()

        if page.searching {
          HStack(spacing: Space.xs) {
            LoadingRing(size: .small)
            Text("Searching…").foregroundStyle(Palette.dim)
          }
          .font(.system(size: 13))
          .listRowSurface()
          .pageCardRow()
          .selectionDisabled()
        } else if let results = page.results {
          if results.isEmpty {
            searchNote("No issues match “\(page.narrowing.text)”.")
          } else {
            rows(results, linked: linked)
          }
        } else {
          searchNote("Type in the search field, then press Return to ask Jira.")
        }

        CardEnd()
      }
    }
    .cardList()
    .scrollIndicators(.never)
    .contentMargins(.bottom, DesktopPage.bottom, for: .scrollContent)
    .safeAreaPadding(.horizontal, Space.lg)
    .focusSection()
    .onKeyPress(.return) {
      guard let cursor else { return .ignored }

      open(cursor)

      return .handled
    }
  }

  private func searchNote(_ text: String) -> some View {
    Text(text).font(.system(size: 13)).foregroundStyle(Palette.dim)
      .listRowSurface()
      .pageCardRow()
      .selectionDisabled()
  }

  private func rows(_ issues: [JiraIssue], linked: Set<String>) -> some View {
    ForEach(issues) { issue in
      JiraMoveAnchor(issue: issue, board: page.model, moved: { await page.load(app) }) { move in
        JiraListRow(
          issue: issue, stage: page.model.stage(issue.status, issue.statusCategory), linked: linked.contains(issue.key)
        )
        .contentShape(.rect)
        .onTapGesture { open(issue.key) }
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(.default) { open(issue.key) }
        .itemActions { JiraIssueActions(issue: issue, open: { open(issue.key) }, move: move) }
      }
      .padding(.vertical, Space.xs)
      .listRowSurface()
      .pageCardRow(chosen: cursor == issue.key)
      .tag(issue.key)
    }
  }

  @ViewBuilder
  private var overlay: some View {
    if page.issues == nil {
      ResourceStatus(resource: page.reading, failure: "Can't read Jira", ghosted: true)
    } else if let board, shown == .board,
      page.shownColumns(board, cards: page.cards(board), backlog: showsBacklog).allSatisfy(\.issues.isEmpty)
    {
      ContentUnavailableView(
        "Nothing here", systemImage: "rectangle.split.3x1",
        description: Text(
          page.narrowing.text.isEmpty && !page.narrowing.narrows
            ? "The board has no issues to show. Settings, Connectors shows whether Jira is connected."
            : "Nothing on the board matches."))
    }
  }
}

private struct JiraListRow: View {
  let issue: JiraIssue
  let stage: String
  let linked: Bool

  var body: some View {
    HStack(spacing: Space.lg) {
      Text(issue.key).font(.mono(12.5)).foregroundStyle(Palette.dim).frame(minWidth: 84, alignment: .leading)

      VStack(alignment: .leading, spacing: 3) {
        Text(issue.summary).font(.system(size: 14.5, weight: .medium)).foregroundStyle(Palette.text)
        Text(about).font(.system(size: 12.5)).foregroundStyle(Palette.dim)
      }
      .lineLimit(1)
      .frame(maxWidth: .infinity, alignment: .leading)

      if linked { LinkedMark() }

      HStack(spacing: Space.xs) {
        if let assignee = issue.assignee {
          PersonPhoto(name: assignee.name, photo: assignee.avatar, source: .jira, size: 22)
        }

        Text(issue.assignee?.name ?? "Unassigned").foregroundStyle(issue.assignee == nil ? Palette.dim : Palette.muted)
      }
      .frame(width: 180, alignment: .leading)

      HStack(spacing: 5) {
        JiraPriorityMark(priority: issue.priority)
        Text(issue.priority)
      }
      .foregroundStyle(Palette.dim)
      .frame(width: 100, alignment: .leading)

      StagePill(label: issue.status, stage: stage).font(.system(size: 12)).frame(width: 140, alignment: .trailing)
    }
    .font(.system(size: 12.5))
    .lineLimit(1)
    .contentShape(.rect)
  }

  private var about: String {
    let progress = issue.subtaskCount.flatMap { $0.total > 0 ? "\($0.done) of \($0.total) sub-tasks done" : nil }

    return [issue.parent.map { "Sub-task of \($0.key)" } ?? issue.type, progress].compactMap { $0 }.joined(
      separator: " · ")
  }
}

private struct ListHeading: View {
  let title: String
  let count: Int?
  let tint: Color?

  var body: some View {
    HStack(spacing: 9) {
      if let tint { Circle().fill(tint).frame(width: 9, height: 9) }
      Text(title).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)

      if let count { CountBubble(note: "\(count)") }
    }
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }
}

private struct PeopleFilter: View {
  let people: [JiraBoardFilter.Person]
  @Binding var chosen: Set<String>

  var body: some View {
    HStack(spacing: Space.xs) {
      ForEach(people) { item in
        let on = chosen.contains(item.id)
        let name = item.person?.name ?? "Unassigned"

        Button {
          if on { chosen.remove(item.id) } else { chosen.insert(item.id) }
        } label: {
          HStack(spacing: Space.xs) {
            if let person = item.person {
              PersonPhoto(name: person.name, photo: person.avatar, source: .jira, size: 24)
            } else {
              Image(systemName: "person").font(.system(size: 13)).foregroundStyle(Palette.muted).frame(width: 24)
            }

            Text(item.person == nil ? name : name.split(separator: " ").first.map(String.init) ?? name)
              .font(.system(size: 13.5, weight: .medium))
              .foregroundStyle(on ? Palette.accent : Palette.text)
          }
          .padding(.leading, -Space.xxs)
          .boardChip(open: on)
        }
        .buttonStyle(.plain)
        .help(name)
        .accessibilityLabel(name)
        .accessibilityAddTraits(on ? .isSelected : [])
      }
    }
  }
}
