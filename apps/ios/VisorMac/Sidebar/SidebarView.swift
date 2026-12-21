import SwiftUI
import VisorKit

struct SidebarView: View {
  static let railColumn = PlaceRail.width + 2 * SidebarPanel.inset
  static let panelInset = SidebarPanel.inset
  static let header = SidebarPanel.header
  static let fade = Space.sm
  @Environment(AppModel.self) private var app
  @State private var search = SidebarSearch()

  var body: some View {
    let place = app.shownTab
    let settings = app.path.last == .settings

    VStack(alignment: .leading, spacing: 0) {
      Color.clear.frame(height: SidebarPanel.header + Space.xxs)
        .overlay(alignment: .topLeading) { RailMascot() }

      HStack(spacing: 0) {
        PlaceRail()

        if Keyboard.shared.sidebarShown {
          Rectangle().fill(Palette.text.opacity(0.06)).frame(width: 1)

          VStack(alignment: .leading, spacing: 0) {
            if settings {
              SettingsSidebar().padding(.horizontal, Space.xs)
            } else if place == .code {
              CodeSidebar()
            } else {
              SearchedConversations(search: search, place: place).padding(.horizontal, Space.xs)
            }

            if place != .code && !settings { SidebarFooter() }
          }
        }
      }
    }
    .padding([.horizontal, .bottom], SidebarPanel.inset)
    .ignoresSafeArea(.container, edges: .top)
    .background { SidebarPanel() }
    .blursUnderModal()
    // oxlint-disable-next-line visor/comments -- AppKit lays the sidebar column over the window content
    // AppKit lays the sidebar column over the window's content, so the scrim the window draws behind Go to and the
    // key guide doesn't reach it.
    .overlay {
      if PaneMap.shared.open {
        PaneMapScrim(map: .shared).transition(DeskMotion.scrim)
      } else if app.paletteOpen || Keyboard.shared.guideOpen {
        ModalScrim(label: "Close") {
          app.paletteOpen = false
          Keyboard.shared.guideOpen = false
        }
        .transition(DeskMotion.scrim)
      }
    }
    .animation(DeskMotion.fade, value: app.paletteOpen || Keyboard.shared.guideOpen || PaneMap.shared.open)
    // oxlint-disable-next-line visor/comments -- AppKit backs the sidebar column with its own glass
    // AppKit backs the sidebar column with glass of its own.
    .background { WindowBackdrop().ignoresSafeArea() }
    .toolbar {
      ToolbarSpacer(.flexible)

      // oxlint-disable-next-line visor/comments -- AppKit keeps a hidden sidebar toolbar items in the title bar
      // AppKit keeps a hidden sidebar's toolbar items in the title bar, beside the page's own items.
      if !Keyboard.shared.treeHidden && !settings && place != .code {
        ToolbarItem {
          SidebarTools(search: search, place: place).padding(.trailing, SidebarPanel.toolbarEnd)
        }
        .sharedBackgroundVisibility(.hidden)
      }
    }
  }
}

private struct SearchedConversations: View {
  @Environment(AppModel.self) private var app
  let search: SidebarSearch
  let place: Place
  @FocusState private var typing: Bool

  var body: some View {
    let scope = SidebarGroup.Scope(place)
    let found =
      scope.conversations && (search.active || typing)
      ? SidebarFound(
        search, place: place, dashboard: app.dashboard, waiting: Set(app.live.needs.rows.compactMap(\.conversation)))
      : nil

    if search.open || search.active {
      SidebarSearchField(search: search, scope: scope, typing: $typing)
        .padding(.horizontal, Space.xs)
        .padding(.bottom, Space.xs)
        .onAppear { typing = true }
        .onChange(of: typing) { _, now in if !now && !search.active { search.open = false } }
    }
    ConversationGroups(
      found: search.active ? found : nil, place: place, scope: scope, query: scope.conversations ? "" : search.query
    )
    .onChange(of: place) {
      search.query = ""
      search.chosen = []
      search.open = false
    }
    .onChange(of: Keyboard.shared.searching, initial: true) { _, asked in if asked { search.open = true } }
  }
}

extension View {
  func fadesAtFoot(top: CGFloat = 0) -> some View {
    mask {
      VStack(spacing: 0) {
        LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom).frame(height: top)
        Color.black
        LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom).frame(height: Space.xxxl)
      }
    }
  }
}

private struct SidebarPanel: View {
  static let inset = Space.floatInset
  static let header: CGFloat = 52
  // oxlint-disable-next-line visor/comments -- AppKit ends the sidebar toolbar about 4 pt short of the column edge
  /// AppKit ends the sidebar's toolbar about 4 pt short of the column's edge.
  static let toolbarEnd: CGFloat = inset + 16 - 4

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 20, style: .continuous)

    let inner = shape.inset(by: 1)

    shape
      .fill(.clear)
      .windowSurface(WindowLayer.sidebar, in: shape)
      .overlay { shape.strokeBorder(Palette.text.opacity(0.1)) }
      .overlay { inner.subtracting(inner.offset(y: 1)).fill(Palette.text.opacity(0.08)) }
      .padding(Self.inset)
      .ignoresSafeArea()
  }
}

private struct ConversationGroups: View {
  @Environment(AppModel.self) private var app
  let found: SidebarFound?
  let place: Place
  let scope: SidebarGroup.Scope
  let query: String
  @AppStorage("sidebar.folded") private var folded = Folded()
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var moves = RowMoves()
  @State private var projects = ProjectMoves()
  @State private var heldProject: String?
  @State private var reads = SidebarReads()
  @State private var allNeeds = false

  var body: some View {
    let dashboard = app.dashboard.map(moves.shown)
    let listed =
      found.map(Self.groups)
      ?? SidebarGroup.all(
        dashboard, needs: app.live.needs, scope: scope, projects: dashboard?.projects.map(projects.order),
        own: own.map { $0.matching(query) }, allNeeds: allNeeds)
    let groups = listed.filter { $0.project == nil || !folded.ids.contains(SidebarGroup.projectsHeading) }
    let rows = groups.flatMap(\.rows)
    let arranging = found == nil ? Arranging(groups: listed, dashboard: dashboard, moves: moves, app: app) : nil

    List(
      selection: Binding {
        selected
      } set: { id in
        switch id {
        case Self.archived: app.path.append(.archived)
        case Self.more: allNeeds = true
        default: rows.first { $0.id == id }?.open(app)
        }
      }
    ) {
      ForEach(groups) { group in
        let open = $folded.open(group.id)

        // oxlint-disable-next-line visor/comments -- AppKit draws a trailing disclosure chevron on section headers
        // AppKit's own section chevron sits trailing, so it's left out.
        Section {
          if open.wrappedValue {
            ForEach(group.rows) { row in
              SidebarRowItem(row: row, selected: row.id == selected, places: group.isSection ? arranging?.rows : nil)
                .tag(row.id)
                .listRowBackground(SelectedRowMark(shown: row.id == selected))
            }

            if group.more > 0 {
              Text("Show \(group.more) more").font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.muted)
                .padding(.leading, Space.xxs).frame(height: 40).padding(.top, Space.xxs).tag(Self.more)
            }
          }
        } header: {
          SidebarHeader(
            group: group, open: open, ruled: ruled(group, in: groups),
            active: group.rows.contains { $0.id == selected }
          )
          .projectReorderable(group, arranging, projects: projects, held: $heldProject)
        }
      }

      if found == nil, let empty = emptyOwn {
        Text(empty.text).font(.system(size: 13)).foregroundStyle(empty.color).selectionDisabled()
      }

      if found == nil, scope.conversations, let archived = dashboard?.archivedCount, archived > 0 {
        SidebarHeader(
          group: SidebarGroup(id: Self.archived, title: "Archived", rows: [], count: archived),
          open: .constant(false), ruled: false, active: false
        )
        .help("Show archived conversations")
        .tag(Self.archived)
      }
    }
    .overlay {
      if let found, found.open.isEmpty, found.archived.isEmpty {
        ContentUnavailableView.search(text: found.query)
      }
    }
    .task(id: Reading(scope: scope, needs: app.live.needs.rows.map(\.id))) {
      await reads.load(scope, client: app.client)
    }
    .onChange(of: app.dashboard.map(RowMoves.Ordering.init)) { moves.settle($1) }
    .onChange(of: moves.dragging) { PaneDrag.shared.lift(conversation: $1) }
    .onChange(of: app.dashboard?.projects) { projects.settle() }
    .listStyle(.sidebar)
    // oxlint-disable-next-line visor/comments -- AppStorage hands the List the change outside the header animation
    // AppStorage hands the List the change outside the header's animation.
    .animation(still ? nil : DeskMotion.panel, value: folded.ids)
    .scrollContentBackground(.hidden)
    .environment(\.defaultMinListRowHeight, SidebarRowLabel.height)
    .contentMargins(.top, SidebarView.fade, for: .scrollContent)
    .contentMargins(.bottom, Space.xxxl, for: .scrollContent)
    .fadesAtFoot(top: SidebarView.fade)
    .frame(maxHeight: .infinity)
    .focusSection()
  }

  private func ruled(_ group: SidebarGroup, in groups: [SidebarGroup]) -> Bool {
    guard let at = groups.firstIndex(where: { $0.id == group.id }), at > 0 else { return false }

    return groups[at - 1].id == "needs" || group.id == "assigned"
  }

  private var own: [SidebarGroup] {
    switch scope {
    case .github:
      SidebarGroup.pulls(reads.pulls.value, needs: app.live.needs, viewing: selected, searching: !query.isEmpty)
    case .jira:
      SidebarGroup.tickets(
        reads.issues.value, board: reads.jira.board, needs: app.live.needs, searching: !query.isEmpty)
    default: []
    }
  }

  private var emptyOwn: (text: String, color: Color)? {
    let read: (problem: String?, loading: Bool)
    let none: String

    switch scope {
    case .github:
      read = (reads.pulls.problem, reads.pulls.loading)
      none = query.isEmpty ? "No open pull requests or review requests." : "No matching pull requests."
    case .jira:
      read = (reads.issues.problem, reads.issues.loading)
      none = query.isEmpty ? "Nothing on the board is assigned to you." : "No matching tickets."
    default: return nil
    }

    if let problem = read.problem { return (problem, Palette.red) }

    guard !read.loading, own.allSatisfy({ $0.matching(query).rows.isEmpty }) else { return nil }

    return (none, Palette.muted)
  }

  private static func groups(_ found: SidebarFound) -> [SidebarGroup] {
    let count = found.open.count

    return [
      SidebarGroup(
        id: "found", title: "\(count) \(count == 1 ? "conversation" : "conversations")",
        rows: found.open.map(SidebarRow.init)),
      SidebarGroup(id: "archived", title: "Archived", rows: found.archived.map(SidebarRow.init), counted: true),
    ]
    .filter { $0.id == "found" || !$0.rows.isEmpty }
  }

  private static let archived = "archived"
  private static let more = "needs.more"

  private struct Reading: Hashable {
    let scope: SidebarGroup.Scope
    let needs: [String]
  }

  private var selected: String? {
    switch app.path.last {
    case .conversation(let key)?: key
    case .pull(let repository, let number)?: SidebarRow.pullId(repository, number)
    case .jiraIssue(let key)?: SidebarRow.issueId(key)
    default: nil
    }
  }
}

struct Folded: RawRepresentable {
  var ids: Set<String>

  init() { ids = [] }

  init(rawValue: String) { ids = Set(rawValue.split(separator: "\n").map(String.init)) }

  var rawValue: String { ids.sorted().joined(separator: "\n") }
}

extension Binding where Value == Folded {
  func open(_ id: String) -> Binding<Bool> {
    Binding<Bool> {
      !wrappedValue.ids.contains(id)
    } set: { open in
      if open { wrappedValue.ids.remove(id) } else { wrappedValue.ids.insert(id) }
    }
  }
}

private struct SidebarHeader: View {
  @Environment(AppModel.self) private var app
  let group: SidebarGroup
  @Binding var open: Bool
  let ruled: Bool
  let active: Bool
  @State private var editing = false

  var body: some View {
    let project = group.project.map { path in app.dashboard?.projects?.first { $0.path == path } ?? Project(path: path)
    }

    VStack(alignment: .leading, spacing: Space.sm) {
      if ruled { Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1) }

      HStack(spacing: Space.xs) {
        title(project)

        Spacer(minLength: Space.xs)

        actions(project)
      }
    }
    .padding(.top, Space.sm)
    .padding(.bottom, Space.xs)
  }

  private func title(_ project: Project?) -> some View {
    // oxlint-disable-next-line visor/comments -- SwiftUI Button swallows the press that starts a List drag
    // A tap rather than a button, so a press on a project's name still lifts the group to drag it.
    HStack(spacing: Space.xs) {
      Image(systemName: "chevron.right")
        .font(.system(size: 10.5, weight: .semibold))
        .foregroundStyle(Palette.muted)
        .rotationEffect(.degrees(open ? 90 : 0))
        .animation(DeskMotion.hover, value: open)
        .frame(width: 14)

      Text(group.title)
        .font(.system(size: 14, weight: .semibold))
        .foregroundStyle(project.map { $0.tint ?? (active ? Palette.accent : Palette.muted) } ?? Palette.muted)
        .lineLimit(1)

      if let count = group.count ?? (group.counted ? group.rows.count : nil) {
        Text(count, format: .number)
          .font(.mono(12, weight: .medium))
          .contentTransition(.numericText(value: Double(count)))
          .animation(DeskMotion.enter, value: count)
          .foregroundStyle(Palette.muted)
          .padding(.horizontal, 6)
          .frame(minHeight: 19)
          .background(Palette.text.opacity(0.08), in: .capsule)
      }
    }
    .contentShape(.rect)
    .onTapGesture(perform: toggle)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits([.isHeader, .isButton])
    .accessibilityValue(open ? "Expanded" : "Collapsed")
    .accessibilityAction(.default, toggle)
  }

  private func toggle() {
    DeskMotion.panel { open.toggle() }
  }

  @ViewBuilder
  private func actions(_ project: Project?) -> some View {
    let tools = HStack(spacing: 0) { buttons(project) }

    if group.id == Dashboard.Section.chats || project != nil || group.id == "assigned" {
      tools.frame(minHeight: 36)
    }
  }

  @ViewBuilder
  private func buttons(_ project: Project?) -> some View {
    if group.id == Dashboard.Section.chats {
      HeaderButton(title: "New chat", symbol: "plus") { app.compose = NewChatRequest() }
    } else if let project {
      HeaderButton(title: "New chat in \(project.name)", symbol: "plus") {
        app.compose = NewChatRequest(directory: project)
      }

      Menu {
        Button("New Chat", systemImage: "plus") { app.compose = NewChatRequest(directory: project) }
        Button("Edit Project…", systemImage: "pencil") { editing = true }
      } label: {
        Image(systemName: "ellipsis").font(.system(size: 13, weight: .medium)).frame(width: 22, height: 22)
      }
      .menuStyle(.button)
      .buttonStyle(.plain)
      .menuIndicator(.hidden)
      .foregroundStyle(Palette.muted)
      .fixedSize()
      .help("More")
      .popover(isPresented: $editing, arrowEdge: .trailing) { ProjectSheet(project: project) }
    } else if group.id == "assigned" {
      HeaderButton(title: "Refresh", symbol: "arrow.clockwise") { Task { await app.refresh() } }
    }
  }
}

private struct SidebarRowItem: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let row: SidebarRow
  let selected: Bool
  let places: RowPlaces?

  var body: some View {
    let label = SidebarRowLabel(row: row, selected: selected).help(
      row.detail.isEmpty ? row.title : "\(row.title)\n\(row.detail)")

    switch row.target {
    case .need(let need, _):
      label.itemActions {
        ForEach(need.actions.filter { $0.id != NeedRow.Action.done }, id: \.id) { action in
          Button(action.label) { app.act(action, on: need) }
        }
      } preview: {
        SidebarRowPreview(row: row)
      }
    case .conversation(let ticket):
      label.conversationMenu(ticket).rowReorderable(ticket, places)
    case .pull(let pull):
      label.itemActions {
        Button("Open Pull Request", systemImage: "arrow.triangle.pull") { row.open(app) }
        if let url = URL(string: pull.url) {
          Button("Open on GitHub", systemImage: "safari") { openURL(url) }
        }
        Button("Copy Link", systemImage: "link") { Clipboard.copy(pull.url) }
      } preview: {
        SidebarRowPreview(row: row)
      }
    case .issue(let issue, _):
      label.itemActions {
        ticketActions(issue.key)
      } preview: {
        SidebarRowPreview(row: row)
      }
    case .assigned(let candidate):
      label.itemActions {
        ticketActions(candidate.key)
      } preview: {
        SidebarRowPreview(row: row)
      }
    }
  }

  @ViewBuilder
  private func ticketActions(_ key: String) -> some View {
    Button("Open Ticket", systemImage: "ticket") { row.open(app) }
    Button("Copy \(key)", systemImage: "doc.on.doc") { Clipboard.copy(key) }
  }
}

private struct SidebarRowPreview: View {
  let row: SidebarRow

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text(row.title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(4)
      Text(row.detail).font(.system(size: 13)).foregroundStyle(Palette.muted).lineLimit(6)
    }
  }
}

private struct Arranging {
  let rows: RowPlaces
  let projects: [[String]]
  let named: [Project]

  init(groups: [SidebarGroup], dashboard: Dashboard?, moves: RowMoves, app: AppModel) {
    rows = RowPlaces(pinned: [], sections: groups.filter(\.isSection).map { $0.rows.map(\.id) }, moves: moves, app: app)
    projects = ProjectOrder.pinGroups(
      groups.compactMap(\.project),
      pinned: dashboard?.pins?.compactMap { $0.kind == "project" ? $0.path : nil } ?? [])
    named = dashboard?.projects ?? []
  }
}

extension View {
  @ViewBuilder
  fileprivate func projectReorderable(
    _ group: SidebarGroup, _ arranging: Arranging?, projects: ProjectMoves, held: Binding<String?>
  ) -> some View {
    if let path = group.project, let arranging {
      reorderable(path, name: group.title, dragging: held) { dragged, _ in
        Order.dropPlacement(arranging.projects, dragged, onto: path).map { placement in
          ReorderLanding(edge: placement.place == .after ? .bottom : .top) {
            Haptics.alignment()
            projects.move(
              arranging.named.first { $0.path == dragged } ?? Project(path: dragged), placement, in: arranging.projects,
              app: arranging.rows.app)
          }
        }
      }
    } else {
      self
    }
  }
}

private struct SidebarRowLabel: View {
  static let height: CGFloat = 37
  let row: SidebarRow
  let selected: Bool

  var body: some View {
    HStack(spacing: Space.xs) {
      Group {
        switch row.target {
        case .need(let need, _): NeedIcon(row: need)
        case .conversation(let ticket) where ticket.isChat && ticket.provider != nil: EmptyView()
        case .conversation(let ticket): StatusIcon(ticket: ticket)
        case .pull(let pull): BranchMark(pull: pull, size: 15)
        case .issue(_, let stage):
          BrandMark.jira.image.renderingMode(.template).resizable().scaledToFit().foregroundStyle(Palette.stage(stage))
        case .assigned: Image(systemName: "ticket").font(.system(size: 14)).foregroundStyle(Palette.dim)
        }
      }
      .frame(width: 17, height: 17)

      if let provider = row.ticket?.provider { ProviderMark(provider: provider, size: 12) }

      if let key = row.key {
        Text(key).font(.mono(12)).foregroundStyle(selected ? Palette.accent : Palette.dim).fixedSize()
      }

      Text("\(lead)\(row.title)").font(.system(size: 14)).foregroundStyle(Palette.text).lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)

      if let instance = row.need?.instance { InstanceBadge(instance: instance, size: 18) }

      if case .assigned(let candidate) = row.target { AssignedStart(candidate: candidate) }
    }
    .frame(minHeight: Self.height - 2 * Space.xxs)
  }

  private var lead: Text { row.need?.needAction.map { Text("\($0) ").fontWeight(.semibold) } ?? Text(verbatim: "") }
}

private struct SelectedRowMark: View {
  let shown: Bool

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: Space.rowRadius, style: .continuous)

    shape.fill(Palette.accent.opacity(shown ? 0.1 : 0))
      .overlay { shape.strokeBorder(Palette.accent.opacity(shown ? 0.35 : 0)) }
      .padding(.horizontal, Space.xs)
  }
}
