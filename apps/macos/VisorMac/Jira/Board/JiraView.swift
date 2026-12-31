import SwiftUI
import VisorKit

struct JiraView: View {
  private enum Shown: String, CaseIterable {
    case board = "Board"
    case search = "Search"
  }

  @Environment(AppModel.self) private var app
  @ShownDashboard private var dashboard
  @Environment(\.desktopLayout) private var desktopLayout
  @AppStorage(JiraSettings.backlog) private var showsBacklog = false
  @AppStorage("jiraTab") private var shown = Shown.board
  @State private var page = JiraBoardPage()
  @State private var pickingBoard = false
  @State private var cursor: String?
  @State private var width: CGFloat = 0

  static let gap = Space.sm

  static func peopleRoom(_ count: Int) -> CGFloat { 500 + 85 * CGFloat(count) }
  static func toolbarRoom(people: Int) -> CGFloat { peopleRoom(people) + 250 }

  static func laneWidth(in width: CGFloat, count: Int, minWidth: CGFloat = DesktopLayout.shared.jiraColumn) -> CGFloat {
    let count = CGFloat(max(count, 1))

    return max(minWidth, (width - gap * (count - 1)) / count)
  }

  private var board: JiraBoard? { page.board(app) }
  private var drag: BoardDrag { page.drag }

  var body: some View {
    Group { content }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .pageTools(room: Self.toolbarRoom(people: people.count)) { tools }
      .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
      .pageTitle("Jira", subtitle: subtitle)
      .onChange(of: page.narrowing.text) { if page.narrowing.text.isEmpty { page.results = nil } }
      .overlay {
        JiraBoardStatus(page: page, showsBoard: shown == .board, backlog: showsBacklog, settings: "Jira")
      }
      .task(id: "\(page.model.choice) \(page.boards(app) != nil)") { await page.watch(app) }
      .jiraMoveDialog(page, in: app)
  }

  private var subtitle: String? {
    guard let board, page.issues(app) != nil else { return nil }

    let count = page.onBoard(board, backlog: showsBacklog, app).count

    let checked = dashboard?.jira?.lastPoll.flatMap(ISO8601.date).map {
      " · checked \($0.formatted(date: .omitted, time: .shortened))"
    }

    return (count == 1 ? "1 ticket" : "\(count) tickets") + (checked ?? "")
  }

  @PageToolsBuilder private var tools: some PageTools {
    PageTool(.leading) { boardPicker }

    PageTool(.leading) {
      DeskSegments(label: "Show", selection: $shown, choices: Shown.allCases.map { ($0, $0.rawValue) }, tabs: true)
    }

    PageGap()

    if shown == .board {
      PageTool {
        PeopleFilter(
          people: people, fits: width >= Self.peopleRoom(people.count), chosen: $page.narrowing.people)
      }

      PageTool { filters }
    }

    PageTool { search }

    PageTool { RefreshButton { await page.refresh(app) }.buttonStyle(ToolbarButtonStyle(iconOnly: true)) }
  }

  private var boardPicker: some View {
    Button {
      pickingBoard.toggle()
    } label: {
      HStack(spacing: Space.xs) {
        Text(board?.name ?? "Choose a board")

        Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
      }
      .font(.desk(.note, weight: .medium))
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
  }

  @ViewBuilder private var search: some View {
    if shown == .search {
      PageSearch(prompt: "Search Jira", text: $page.narrowing.text, staysOpen: true) {
        Task { await page.search(app) }
      }
    } else {
      PageSearch(prompt: "Filter the board", text: $page.narrowing.text) {
        shown = .search
        Task { await page.search(app) }
      }
      .help("Filter the board, or press Return to search Jira")
    }
  }

  private func choose(_ id: Int) {
    page.column = nil
    page.model.choose(id)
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
      JiraSearchResults(page: page, cursor: $cursor, open: open)
    } else if let board, page.issues(app) != nil {
      let cards = page.cards(board, app)

      lanes(board, cards: cards, shown: page.shownColumns(board, cards: cards, backlog: showsBacklog))
    } else if page.reading(app)?.issues.problem == nil, app.queries[SettingsService.snapshot].problem == nil {
      JiraBoardGhost(board: board, drag: drag)
    }
  }

  private var runs: [String: String] {
    let runs = (dashboard?.conversations ?? []).filter { $0.isRun(of: $0.key) }

    return Dictionary(runs.map { ($0.key, $0.statusLine) }) { first, _ in first }
  }

  private func lanes(_ board: JiraBoard, cards: [JiraIssue], shown: [ShownJiraColumn]) -> some View {
    let linked = dashboard?.linkedTicketKeys ?? []
    let runs = runs

    return GeometryReader { geometry in
      let width = Self.laneWidth(in: geometry.size.width, count: shown.count, minWidth: desktopLayout.jiraColumn)

      ScrollViewReader { proxy in
        ScrollView(.horizontal) {
          HStack(alignment: .top, spacing: Self.gap) {
            ForEach(Array(shown.enumerated()), id: \.element.name) { place, item in
              JiraColumn(
                place: place, column: item, board: board, drag: drag, linked: linked, runs: runs, chosen: cursor,
                onOpen: { open($0.key) },
                model: page.model,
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
        .stepsWithArrows { direction in
          step(direction, in: shown)

          if let cursor { withAnimation(.snappy) { proxy.scrollTo(cursor) } }
        }
        .focusSection()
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
}

private struct PeopleFilter: View {
  let people: [JiraBoardFilter.Person]
  let fits: Bool
  @Binding var chosen: Set<String>

  var body: some View {
    if fits {
      HStack(spacing: Space.xs) { ForEach(people) { chip($0) } }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Filter by person")
    } else {
      FilterPill(title: title, active: !chosen.isEmpty, group: FilterGroup(title: nil, rows: people.map(row)))
    }
  }

  private var title: String {
    let picked = people.filter { chosen.contains($0.id) }

    return picked.count == 1 ? picked[0].firstName : picked.isEmpty ? "People" : "\(picked.count) people"
  }

  private func chip(_ item: JiraBoardFilter.Person) -> some View {
    let on = chosen.contains(item.id)

    return Button {
      toggle(item)
    } label: {
      HStack(spacing: Space.xs) {
        if let person = item.person {
          PersonPhoto(name: person.name, photo: person.avatar, source: .jira, size: 20).padding(.leading, -Space.xxs)
        } else {
          Image(systemName: "person").font(.system(size: 13))
        }

        Text(item.firstName)
      }
      .filterChip(on: on)
    }
    .buttonStyle(.plain)
    .help(item.name)
    .accessibilityLabel(item.name)
    .accessibilityAddTraits(on ? .isSelected : [])
  }

  private func row(_ item: JiraBoardFilter.Person) -> FilterRow {
    FilterRow(id: item.id, title: item.name, selected: chosen.contains(item.id)) { toggle(item) }
  }

  private func toggle(_ item: JiraBoardFilter.Person) { chosen.formSymmetricDifference([item.id]) }
}

extension JiraBoardFilter.Person {
  fileprivate var name: String { person?.name ?? "Unassigned" }

  fileprivate var firstName: String { name.split(separator: " ").first.map(String.init) ?? name }
}
