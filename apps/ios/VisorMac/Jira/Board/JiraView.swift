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

  private var board: JiraBoard? { page.board(app) }
  private var drag: BoardDrag { page.drag }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if shown != .search {
        top
          .padding(.horizontal, Space.lg)
          .padding(.top, DesktopPage.top)
          .padding(.bottom, DesktopPage.gap)
      }

      content
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .pageTitle("Jira", subtitle: subtitle)
    .onChange(of: page.narrowing.text) { if page.narrowing.text.isEmpty { page.results = nil } }
    .overlay { overlay }
    .task(id: "\(page.model.choice) \(page.boards(app) != nil)") { await page.watch(app) }
    #if DEBUG
      // oxlint-disable-next-line visor/comments -- -jiraSearch is passed by the screenshot capture script
      // For screenshots: `-jiraTab Search -jiraSearch <text>` searches Jira for the text once the board has loaded.
      .task(id: page.issues(app) == nil) {
        guard page.issues(app) != nil, let text = UserDefaults.standard.string(forKey: "jiraSearch") else { return }

        page.narrowing.text = text
        await page.search(app)
      }
    #endif
    .confirmationDialog(
      drag.choice.map { "Move \($0.issue.key) to" } ?? "", isPresented: drag.choosing, titleVisibility: .visible,
      presenting: drag.asking ? drag.choice : nil
    ) { choice in
      ForEach(choice.moves) { move in
        Button(move.status) { Task { await page.take(move, for: choice.issue, noting: choice.column, app: app) } }
      }
    }
  }

  private var top: some View {
    VStack(spacing: DesktopPage.gap) {
      header
      controls
    }
  }

  private var subtitle: String? {
    guard let board, page.issues(app) != nil else { return nil }

    let count = page.onBoard(board, backlog: showsBacklog, app).count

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
      .anchoredPopover(isPresented: $pickingBoard, arrowEdge: .bottom) {
        JiraBoardChooser(current: board?.id, saved: page.boards(app)) { id in
          pickingBoard = false
          choose(id)
        } changed: {
          await page.refresh(app)
        }
      }
    } actions: {
      if shown == .search {
        PageSearch(prompt: searchPrompt, text: $page.narrowing.text) {
          Task { await page.search(app) }
        }
      } else {
        PageSearch(prompt: "Filter the board", text: $page.narrowing.text) {
          shown = .search
          Task { await page.search(app) }
        }
        .help("Filter the board, or press Return to search Jira")
      }

      RefreshButton { await page.refresh(app) }
    }
  }

  private var searchPrompt: String { "Search \(page.searchScope(app)), then press Return" }

  private func choose(_ id: Int) {
    page.column = nil
    page.model.choose(id)
  }

  private var controls: some View {
    HStack(spacing: Space.sm) {
      DeskSegments(label: "Show", selection: $shown, choices: Shown.allCases.map { ($0, $0.rawValue) }, tabs: true)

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
      page.narrowing.people(shown: page.onBoard(board, backlog: showsBacklog, app), all: page.cards(board, app)).prefix(
        8))
  }

  @ViewBuilder
  private var content: some View {
    if shown == .search {
      JiraSearchResults(page: page, cursor: $cursor, open: open) { top }
    } else if let board, page.issues(app) != nil {
      let cards = page.cards(board, app)

      lanes(board, cards: cards, shown: page.shownColumns(board, cards: cards, backlog: showsBacklog))
    } else if page.reading(app)?.issues.problem == nil, app.queries[SettingsService.snapshot].problem == nil {
      JiraBoardGhost(board: board, drag: drag)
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
                onMoved: {},
                onRefresh: { await page.refresh(app) },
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
        .scrollEdgeFades(.horizontal)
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
    let shown = board.map { page.onBoard($0, backlog: showsBacklog, app) } ?? []

    return JiraFilterMenu(
      board: board, filter: $page.narrowing, showsBacklog: $showsBacklog,
      backlogCount: page.backlogCount(app),
      types: page.narrowing.types(shown: shown))
  }

  @ViewBuilder
  private var overlay: some View {
    if let reading = page.reading(app), reading.issues.value == nil {
      ResourceStatus(resource: reading.issues, failure: "Can't read Jira", ghosted: true)
    } else if page.reading(app) == nil {
      ResourceStatus(resource: app.queries[SettingsService.snapshot], failure: "Can't read Jira", ghosted: true)
    } else if let board, shown == .board,
      page.shownColumns(board, cards: page.cards(board, app), backlog: showsBacklog).allSatisfy(\.issues.isEmpty)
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
          HStack(spacing: Space.sm) {
            if let person = item.person {
              PersonPhoto(name: person.name, photo: person.avatar, source: .jira, size: 26)
            } else {
              Image(systemName: "person").font(.system(size: 15)).frame(width: 26)
            }

            Text(item.person == nil ? name : name.split(separator: " ").first.map(String.init) ?? name)
          }
          .padding(.leading, -Space.xs)
          .filterChip(on: on)
        }
        .buttonStyle(.plain)
        .help(name)
        .accessibilityLabel(name)
        .accessibilityAddTraits(on ? .isSelected : [])
      }
    }
  }
}
