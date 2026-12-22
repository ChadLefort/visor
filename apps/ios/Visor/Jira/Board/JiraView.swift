import SwiftUI
import VisorKit

struct JiraView: View {
  @Environment(AppModel.self) private var app
  @AppStorage(JiraSettings.backlog) private var showsBacklog = false
  @State private var page = JiraBoardPage()
  @State private var choosingBoard = false
  @State private var moving: JiraIssue?
  @State private var place = ScrollPosition()
  @State private var scrolled = BoardScroll()

  private var board: JiraBoard? { page.board(app) }
  private var drag: BoardDrag { page.drag }

  var body: some View {
    content
      .screenBackground()
      .pageTitle("Jira", subtitle: board?.name ?? " ")
      .searchInBar("Filter, or search Jira", text: $page.narrowing.text)
      .onSubmit { Task { await page.search(app) } }
      .onChange(of: page.narrowing.text) { if page.narrowing.text.isEmpty { page.results = nil } }
      .barItems { ToolbarItem(placement: .topBarTrailing) { filters } }
      .overlay { overlay }
      .task(id: "\(page.model.choice) \(page.boards(app) != nil)") { await page.watch(app) }
      .sheet(item: $moving) { issue in
        JiraMoveSheet(key: issue.key, status: issue.status, board: page.model) {}
      }
      .sheet(isPresented: $choosingBoard) {
        JiraBoardsSheet(current: board?.id, saved: page.boards(app)) { id in
          page.column = nil
          page.model.choose(id)
        } onChange: {
          await page.refresh(app)
        }
      }
      .confirmationDialog(
        drag.choice.map { "Move \($0.issue.key) to" } ?? "", isPresented: drag.choosing, titleVisibility: .visible,
        // Read here, not only in the binding, so the dialog opens once the drag stops carrying.
        presenting: drag.asking ? drag.choice : nil
      ) { choice in
        ForEach(choice.moves) { move in
          Button(move.status) { Task { await page.take(move, for: choice.issue, noting: choice.column, app: app) } }
        }
      }
      .sensoryFeedback(.impact(weight: .medium), trigger: drag.lifted) { _, lifted in lifted != nil }
      .sensoryFeedback(.success, trigger: drag.dropped)
      .sensoryFeedback(.error, trigger: drag.refused)
  }

  @ViewBuilder
  private var content: some View {
    if page.searching || page.results != nil {
      List { searchSection }.scrollContentBackground(.hidden)
    } else if let board, page.issues(app) != nil {
      columns(board).transition(.opacity.animation(.easeOut(duration: 0.25)))
    } else if page.reading(app)?.issues.problem == nil {
      GhostBoard().transition(.opacity.animation(.easeOut(duration: 0.25)))
    } else {
      Color.clear
    }
  }

  private func columns(_ board: JiraBoard) -> some View {
    let cards = page.cards(board, app)
    let linked = app.dashboard?.linkedTicketKeys ?? []

    return ScrollView(.horizontal) {
      HStack(alignment: .top, spacing: 12) {
        ForEach(page.shownColumns(board, cards: cards, backlog: showsBacklog), id: \.name) { item in
          JiraColumn(
            column: item, board: board, drag: drag, linked: linked,
            onMove: { moving = $0 },
            onLift: { page.lift($0, app) },
            onDrop: { keys in drop(keys, on: item.name, cards: cards, board: board) },
            onRefresh: { await page.refresh(app) }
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
        DropStrip(columns: page.shownColumns(board, cards: cards, backlog: showsBacklog), board: board, drag: drag) {
          column, keys in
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

  private var filters: some View {
    let shown = board.map { page.onBoard($0, backlog: showsBacklog, app) } ?? []

    return JiraFilterMenu(
      board: board, filter: $page.narrowing, column: $page.column, showsBacklog: $showsBacklog,
      backlogCount: page.backlogCount(app),
      people: page.narrowing.people(shown: shown, all: board.map { page.cards($0, app) } ?? []),
      types: page.narrowing.types(shown: shown)
    ) {
      choosingBoard = true
    }
  }

  @ViewBuilder
  private var searchSection: some View {
    Section("Search Jira") {
      if page.searching {
        HStack {
          LoadingRing()
          Text("Searching…").foregroundStyle(Palette.dim)
        }
      } else if let results = page.results, results.isEmpty {
        Text("No issues match “\(page.narrowing.text)”.").foregroundStyle(Palette.dim)
      } else {
        let linked = app.dashboard?.linkedTicketKeys ?? []

        ForEach(page.results ?? []) { issue in
          NavigationLink(value: Route.jiraIssue(issue.key)) {
            JiraIssueRow(
              issue: issue, stage: page.model.stage(issue.status, issue.statusCategory, app.queries),
              linked: linked.contains(issue.key), showsStatus: true)
          }
        }
      }
    }
    .listRowBackground(Palette.panel)
  }

  @ViewBuilder
  private var overlay: some View {
    if let reading = page.reading(app), reading.issues.value == nil {
      ResourceStatus(resource: reading.issues, failure: "Can't read Jira", ghosted: true)
    } else if page.reading(app) == nil {
      ResourceStatus(resource: app.queries[SettingsService.snapshot], failure: "Can't read Jira", ghosted: true)
    } else if let board, page.results == nil, !page.searching,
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

  private func drop(_ keys: [String], on column: String, cards: [JiraIssue], board: JiraBoard, reveal: Bool = false) {
    let names = page.shownColumns(board, cards: cards, backlog: showsBacklog).map(\.name)
    let index = names.firstIndex(of: column)

    page.drop(keys, on: column, cards: cards, board: board, app: app) { changed in
      let at = reveal && changed ? index : names.indices.contains(scrolled.nearestIndex) ? scrolled.nearestIndex : nil

      withAnimation(.snappy) { place.scrollTo(x: at.map(scrolled.start) ?? scrolled.nearest) }

      return at.map { names[$0] } ?? column
    }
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
