import SwiftUI
import VisorKit

/// The Jira board, as the web's: each of the board's columns a section of its issues, sub-tasks that
/// left their parent's column as cards of their own, and the backlog hidden until asked. A picker
/// narrows it to one column, to the owner's issues or to another saved board, and searching Jira
/// finds issues across the board's projects.
struct JiraView: View {
  @Environment(AppModel.self) private var app
  /// The board this phone follows, by Jira's id; 0 for the default one.
  @AppStorage("jiraBoard") private var chosen = 0
  @AppStorage("jiraBacklog") private var showsBacklog = false
  @State private var reading = Resource<Board>()
  @State private var filter = ""
  @State private var column: String?
  @State private var mine = false
  @State private var results: [JiraIssue]?
  @State private var searching = false
  @State private var moving: JiraIssue?

  private var board: JiraBoard? { boards?.board(chosen == 0 ? nil : chosen) }

  var body: some View {
    List {
      if searching || results != nil { searchSection }

      if let board, issues != nil {
        ForEach(shownColumns(board), id: \.name) { column in
          Section {
            ForEach(column.issues) { issue in
              NavigationLink(value: Route.jiraIssue(issue.key)) {
                JiraIssueRow(issue: issue, stage: board.stage(status: issue.status, category: issue.statusCategory))
              }
              .swipeActions(edge: .leading) {
                Button("Move", systemImage: "arrow.right.circle") { moving = issue }.tint(Palette.blue)
              }
            }
          } header: {
            ColumnHeader(name: column.name, stage: column.stage, count: column.issues.count)
          }
          .listRowBackground(Palette.panel)
        }
      }
    }
    .scrollContentBackground(.hidden)
    .background(Palette.bg)
    .navigationTitle("Jira")
    .navigationSubtitle(board?.name ?? "")
    .toolbarTitleDisplayMode(.large)
    .searchable(text: $filter, prompt: "Filter, or search Jira")
    .onSubmit(of: .search) { Task { await search() } }
    .onChange(of: filter) { if filter.isEmpty { results = nil } }
    .toolbar { ToolbarItem(placement: .topBarTrailing) { filters } }
    .paletteButton()
    .overlay { overlay }
    .refreshable { await load() }
    .task(id: chosen) { await load() }
    .sheet(item: $moving) { issue in
      JiraMoveSheet(key: issue.key, status: issue.status, board: board) { await load() }
    }
  }

  // MARK: Columns

  private struct ShownColumn {
    let name: String
    let stage: String
    let issues: [JiraIssue]
  }

  private func shownColumns(_ board: JiraBoard) -> [ShownColumn] {
    let all = (issues ?? []) + board.subtaskCards(issues: issues ?? [], subtasks: subtasks)
    let typed = filter.trimmingCharacters(in: .whitespaces)
    let hidden = showsBacklog ? nil : board.backlogColumn
    let shown = all.filter { issue in
      (!mine || issue.mine == true)
        && (typed.isEmpty
          || "\(issue.key) \(issue.parent?.key ?? "") \(issue.summary)".localizedStandardContains(typed))
    }

    return board.shownColumns.compactMap { item in
      guard item.name != hidden, column == nil || column == item.name else { return nil }

      let held = shown.filter { board.column(of: $0) == item.name }

      // While filtering, an empty column steps aside rather than leaving a heading with nothing under it.
      return held.isEmpty && (!typed.isEmpty || mine)
        ? nil : ShownColumn(name: item.name, stage: item.lanes.first?.stage ?? "new", issues: held)
    }
  }

  private var backlogCount: Int {
    guard let board, let backlog = board.backlogColumn else { return 0 }

    return ((issues ?? []) + board.subtaskCards(issues: issues ?? [], subtasks: subtasks)).count {
      board.column(of: $0) == backlog
    }
  }

  // MARK: Filters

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

  // MARK: Search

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

  // MARK: Loading

  @ViewBuilder
  private var overlay: some View {
    if issues == nil {
      ResourceStatus(resource: reading, failure: "Can't read Jira")
    } else if let board, shownColumns(board).allSatisfy(\.issues.isEmpty), results == nil {
      ContentUnavailableView(
        "Nothing here", systemImage: "rectangle.split.3x1",
        description: Text(
          filter.isEmpty && !mine ? "The board has no issues to show." : "Nothing on the board matches."))
    }
  }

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

/// A column's heading: its first status's colour, its name and how many it holds.
private struct ColumnHeader: View {
  let name: String
  let stage: String
  let count: Int

  var body: some View {
    HStack(spacing: 8) {
      Circle().fill(Palette.stage(stage)).frame(width: 8, height: 8)
      Text(name)
      Text("\(count)").font(.caption.monospacedDigit()).foregroundStyle(Palette.dim)
    }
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
  @State private var moves: [JiraTransition]?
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
        if moves == nil {
          ProgressView()
        } else if moves?.allSatisfy({ $0.status == status }) == true {
          ContentUnavailableView("No other statuses from here", systemImage: "arrow.triangle.branch")
        }
      }
      .task {
        moves =
          await app.attempt("Couldn't read where \(key) can move") {
            try await $0.get("/api/jira/issues/\(key)/transitions", as: [JiraTransition].self)
          } ?? []
      }
    }
    .failureAlert()
    .presentationDetents([.medium, .large])
  }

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
