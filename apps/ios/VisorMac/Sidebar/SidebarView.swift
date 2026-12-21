import SwiftUI
import VisorKit

struct SidebarView: View {
  @Environment(DrawerWidths.self) private var drawers
  @State private var search = SidebarSearch()

  var body: some View {
    #if DEBUG
      let _ = HitchMeter.body("SidebarView")
    #endif
    let openWidth = drawers.navigationShown
    let tree = max(openWidth - PlaceRail.width - 2 * SidebarPanel.inset, 0)

    // oxlint-disable-next-line visor/comments -- SidebarLayerHost keeps the sidebar at its open width and masks it on a CALayer during slides
    HStack(spacing: 0) {
      VStack(spacing: 0) {
        RailMascot()
          .padding(.top, SidebarPanel.headerTop)
          .frame(height: SidebarPanel.header, alignment: .top)
        PlaceRail()
      }
      .frame(width: PlaceRail.width)
      .padding(.leading, SidebarPanel.inset)
      .padding(.vertical, SidebarPanel.inset)
      .background { SidebarRailPanel() }
      .vimArea(.rail)

      HStack(spacing: 0) {
        Rectangle().fill(Palette.text.opacity(0.06)).frame(width: 1)
          .padding(.top, SidebarPanel.header)
          .vimLandingDim(.sidebar)

        SidebarTree(search: search)
      }
      .frame(width: tree, alignment: .topLeading)
      .clipShape(SidebarPanel.wing.inset(by: 1))
      .padding(.vertical, SidebarPanel.inset)
      .padding(.trailing, SidebarPanel.inset)
      .frame(width: tree + SidebarPanel.inset, alignment: .topLeading)
      .frame(maxHeight: .infinity, alignment: .topLeading)
      .background { SidebarWingPanel() }
      .vimArea(.sidebar)
    }
    .frame(width: openWidth, alignment: .topLeading)
    .frame(maxHeight: .infinity, alignment: .topLeading)
    .ignoresSafeArea(.container, edges: .top)
    .blursUnderModal()
    // oxlint-disable-next-line visor/comments -- SidebarLayerHost sits above the split view content
    // SidebarLayerHost sits above the split view's content, so the scrim the window draws behind modals doesn't
    // reach it.
    .sidebarModalScrim()
  }
}

private struct SidebarTree: View {
  let search: SidebarSearch
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    let sidebar = paneStore.sidebar
    let place = sidebar.place
    let settings = sidebar.settings
    let diff = settings ? nil : DiffSidebarStore.shared.current
    let shown = settings ? "settings" : diff != nil ? "diff" : place.rawValue

    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 0) {
        if paneStore.chrome { FocusedPlaceMark(place: place, settings: settings) }

        Spacer(minLength: 0)

        if !settings && place != .code && diff == nil {
          SidebarTools(search: search, place: place)
          // oxlint-disable-next-line visor/comments -- the window's buttons sit in this header while the sidebar is open
          // A narrow sidebar gives up the tools' gap from the corner before they reach the window's buttons.
          Spacer(minLength: 0).frame(maxWidth: SidebarPanel.corner)
        }
      }
      .padding(.leading, WindowLights.gap + WindowLights.span)
      .frame(height: SidebarPanel.headerRow)
      .padding(.top, SidebarPanel.headerTop)
      .frame(height: SidebarPanel.header, alignment: .top)

      Group {
        if settings {
          SettingsSidebar().padding(.horizontal, Space.xs)
        } else if let diff {
          ChangedFileTreePane(content: diff)
        } else if place == .code {
          CodeSidebar()
        } else {
          SearchedConversations(search: search, place: place).padding(.horizontal, Space.xs)
        }
      }
      .sidebarScroll(shown)
      .id(settings ? "settings" : diff != nil ? "diff" : place == .code ? "code" : "places")
      .transition(.asymmetric(insertion: .opacity, removal: .identity))
      .mounted(at: .sidebarList)

      if place != .code && !settings && diff == nil { SidebarFooter().mounted(at: .sidebarList) }
    }
    .animation(still ? nil : DeskMotion.fade, value: shown)
    .onChange(of: place) {
      search.query = ""
      search.chosen = []
      search.open = false
    }
  }
}

private struct SearchedConversations: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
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
      found: search.active ? found : nil, place: place, query: scope.conversations ? "" : search.query
    )
    .onChange(of: keyboard.searching, initial: true) { _, asked in if asked { search.open = true } }
  }
}

extension View {
  func fadesAtFoot() -> some View { scrollEdgeFades() }
}

private struct ConversationGroups: View {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore
  @Environment(VimFocus.self) private var vimFocus
  let found: SidebarFound?
  let place: Place
  let query: String
  @AppStorage("sidebar.folded") private var folded = Folded()
  @AppStorage("sidebar.archived.open") private var archivedOpen = false
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var moves = RowMoves()
  @State private var projects = ProjectMoves()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var heldProject: String?
  @State private var reads = SidebarReads()
  @State private var unfolded: Set<SidebarRow.Fold> = []
  @State private var stacks: [String: Bool] = [:]
  @State private var cursor: String?

  var body: some View {
    #if DEBUG
      let _ = HitchMeter.body("ConversationGroups")
    #endif
    let dashboard = app.dashboard.map(moves.shown)
    let listed =
      found.map(Self.groups)
      ?? SidebarGroup.all(
        dashboard, needs: app.live.needs, scope: scope, projects: dashboard?.projects.map(projects.order),
        own: own.map { $0.matching(query) }, unfolded: unfolded)
    let groups = listed.filter { $0.project == nil || !folded.ids.contains(SidebarGroup.projectsHeading) }
    let archived = archivedGroup(dashboard)
    let rows = (groups + [archived].compactMap(\.self)).flatMap(\.rows)
    let arranging = found == nil ? Arranging(groups: listed, dashboard: dashboard, moves: moves, app: app) : nil
    let active = cursor ?? selected
    let ring = vimFocus.holdsCursor(in: .sidebar)

    List(
      selection: Binding {
        active
      } set: { id in
        cursor = id

        if !vimFocus.keyboardFocused {
          ListRowClick.handleOrRun { open(id, rows: rows) }
        }
      }
    ) {
      ForEach(groups) { group in
        groupSection(group, in: groups, active: active, ring: ring, rows: rows, arranging: arranging)
      }

      if found == nil, let empty = emptyOwn {
        Text(empty.text).font(.system(size: 13)).foregroundStyle(empty.color).selectionDisabled()
      }

      if let archived {
        groupSection(archived, in: groups, active: active, ring: ring, rows: rows, arranging: nil, open: $archivedOpen)
      }
    }
    .listSelectionHidden()
    .onKeyPress(.return) {
      guard let active else { return .ignored }

      open(active, rows: rows)

      return .handled
    }
    .onChange(of: selected) { _, next in
      if !vimFocus.holdsCursor(in: .sidebar) { cursor = next }
    }
    .onChange(of: vimFocus.holdsCursor(in: .sidebar)) { _, showing in
      if !showing { cursor = selected }
    }
    .onChange(of: vimFocus.focusedArea) { _, area in
      if area == .sidebar, cursor == nil { cursor = selected ?? rows.first?.id }
    }
    .overlay {
      if let found, found.open.isEmpty, found.archived.isEmpty {
        ContentUnavailableView.search(text: found.query)
      }
    }
    .task(id: archived != nil && archivedOpen) {
      if archived != nil, archivedOpen { await archivedPages.watch() }
    }
    .task(id: Reading(scope: scope, needs: app.live.needs.rows.map(\.id))) {
      await reads.watch(scope, app.queries)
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
    .contentMargins(.top, Space.sm, for: .scrollContent)
    .contentMargins(.bottom, Space.xl, for: .scrollContent)
    .scrollEdgeFades()
    .frame(maxHeight: .infinity)
    .focusSection()
  }

  @ViewBuilder
  private func groupSection(
    _ group: SidebarGroup, in groups: [SidebarGroup], active: String?, ring: Bool, rows: [SidebarRow],
    arranging: Arranging?, open folding: Binding<Bool>? = nil
  ) -> some View {
    let open = folding ?? $folded.open(group.id)

    // oxlint-disable-next-line visor/comments -- AppKit's section chevron and SwiftUI's outline expansion
    // AppKit's own section chevron sits trailing, so the header folds the rows instead. The section itself is always
    // expanded, since a sidebar List never shows rows added to one that began empty unless it's told so.
    Section(isExpanded: .constant(true)) {
      if open.wrappedValue {
        ForEach(group.rows) { row in
          let project = chatProject(row, in: group)
          HStack(spacing: 0) {
            SidebarRowItem(
              row: row, selected: row.id == selected, places: group.isSection ? arranging?.rows : nil,
              project: project)
            trailing(row, in: group)
          }
          .sidebarRow(chosen: row.id == selected, focused: ring && row.id == active, wash: project?.wash(0.06))
          .onTapGesture {
            guard row.id != selected else { return }
            ListRowClick.handleTap {
              cursor = row.id
              self.open(row.id, rows: rows)
            }
          }
          .tag(row.id)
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

  private func open(_ id: String?, rows: [SidebarRow]) {
    guard let row = rows.first(where: { $0.id == id }) else { return }

    switch row.target {
    case .fold(.archived, _): Task { await archivedPages.more() }
    case .fold(let fold, let open):
      DeskMotion.panel { if open { unfolded.remove(fold) } else { unfolded.insert(fold) } }
    case .stack(let stack, let open): DeskMotion.panel { stacks[stack.id] = !open }
    default: row.open(app, from: place)
    }
  }

  private func chatProject(_ row: SidebarRow, in group: SidebarGroup) -> Project? {
    guard group.id == "running", let ticket = row.ticket, ticket.isChat else { return nil }

    return app.project(at: ticket.repository)
  }

  private func ruled(_ group: SidebarGroup, in groups: [SidebarGroup]) -> Bool {
    guard let at = groups.firstIndex(where: { $0.id == group.id }), at > 0 else { return false }

    return groups[at - 1].id == "needs" || group.id == "assigned"
  }

  private var scope: SidebarGroup.Scope { SidebarGroup.Scope(place) }

  private var own: [SidebarGroup] {
    switch scope {
    case .github:
      SidebarGroup.pulls(
        reads.overview(app.queries).value?.open, needs: app.live.needs, viewing: selected, searching: !query.isEmpty,
        stacks: stacks)
    case .jira:
      SidebarGroup.tickets(
        reads.issues(app.queries)?.value, board: reads.jira.board(app.queries), needs: app.live.needs,
        searching: !query.isEmpty)
    case .crons: SidebarGroup.crons(app.dashboard, needs: app.live.needs)
    default: []
    }
  }

  private var emptyOwn: (text: String, color: Color)? {
    let read: (problem: String?, loading: Bool)
    let none: String

    switch scope {
    case .github:
      read = (reads.overview(app.queries).problem, reads.overview(app.queries).loading)
      none = query.isEmpty ? "No open pull requests or review requests." : "No matching pull requests."
    case .jira:
      read = (reads.issues(app.queries)?.problem, reads.issues(app.queries)?.loading ?? true)
      none = query.isEmpty ? "Nothing on the board is assigned to you." : "No matching tickets."
    case .crons:
      read = (nil, app.dashboard == nil)
      none = query.isEmpty ? "No open cron conversations." : "No matching cron conversations."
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

  private var archivedPages: Pages<ArchivedPage> { app.queries[ChatsService.archivedPages()] }

  /// Archived chats fold open in place under the other groups, as on the web, and load a page at a time.
  private func archivedGroup(_ dashboard: Dashboard?) -> SidebarGroup? {
    guard found == nil, scope.conversations, let count = dashboard?.archivedCount, count > 0 else { return nil }

    var rows = archivedOpen ? archivedPages.items.map(SidebarRow.init) : []

    if archivedOpen, !archivedPages.ended {
      rows.append(SidebarRow(.archived, title: archivedPages.fetching ? "Loading…" : "Show more", open: false))
    }

    return SidebarGroup(id: Self.archived, title: "Archived", rows: rows, count: count)
  }

  @ViewBuilder
  private func trailing(_ row: SidebarRow, in group: SidebarGroup) -> some View {
    switch (group.id, row.target) {
    case (Self.archived, .conversation(let ticket)):
      rowButton("Unarchive \(ticket.summary)", symbol: "tray.and.arrow.up", hint: "Unarchive") {
        app.perform(.archive(ticket.key, false))
      }
    case (SidebarGroup.snoozed, .conversation(let ticket)):
      rowButton("Unsnooze \(ticket.summary)", symbol: "alarm.waves.left.and.right", hint: "Unsnooze") {
        app.perform(.snooze(ticket.key, until: nil))
      }
    case (_, .dismissed(let dismissal)):
      rowButton("Restore \(dismissal.title)", symbol: "arrow.uturn.backward", hint: "Restore to Needs you") {
        app.restoreNeed(dismissal.key)
      }
    default: EmptyView()
    }
  }

  private func rowButton(_ title: String, symbol: String, hint: String, action: @escaping () -> Void) -> some View {
    Button(title, systemImage: symbol, action: action)
      .labelStyle(.iconOnly)
      .buttonStyle(.plain)
      .foregroundStyle(Palette.muted)
      .padding(.trailing, Space.sm)
      .hint(hint)
  }

  private struct Reading: Hashable {
    let scope: SidebarGroup.Scope
    let needs: [String]
  }

  private var selected: String? {
    switch paneStore.sidebar.path.last {
    case .conversation(let key)?: key
    case .pull(let repository, let number)?: SidebarRow.pullId(repository, number)
    case .jiraIssue(let key)?: SidebarRow.issueId(key)
    default: nil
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
      if ruled { SidebarDivider() }

      HStack(spacing: Space.xs) {
        title(project)

        Spacer(minLength: Space.xs)

        actions(project)
      }
      .padding(.horizontal, Space.xs)
      .background {
        if let wash = project?.wash(0.12) {
          RoundedRectangle(cornerRadius: Space.sm, style: .continuous).fill(wash)
        }
      }
    }
    .padding(.top, Space.sm)
    .padding(.bottom, Space.xs)
  }

  private func title(_ project: Project?) -> some View {
    // oxlint-disable-next-line visor/comments -- SwiftUI Button swallows the press that starts a List drag
    // A tap rather than a button, so a press on a project's name still lifts the group to drag it.
    SidebarSectionLabel(
      project?.name ?? group.title,
      count: group.count ?? (group.counted ? group.rows.count : nil),
      open: open,
      accent: project != nil && active
    ) {
      if let project { ProjectIcon(project: project, size: 16) }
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
      .buttonStyle(HoverRowStyle(radius: 6))
      .menuIndicator(.hidden)
      .foregroundStyle(Palette.muted)
      .fixedSize()
      .hint("More")
      .anchoredPopover(isPresented: $editing, arrowEdge: .trailing) { ProjectSheet(project: project) }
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
  let project: Project?

  var body: some View {
    let label = SidebarRowLabel(row: row, selected: selected, project: project).help(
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
    case .dismissed(let dismissal):
      label.itemActions {
        Button("Restore", systemImage: "arrow.uturn.backward") { app.restoreNeed(dismissal.key) }
      }
    case .stack(_, let open):
      label.accessibilityValue(open ? "Expanded" : "Collapsed")
    case .fold:
      Text(row.title).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.muted)
        .padding(.leading, Space.xxs).frame(maxWidth: .infinity, minHeight: 40, alignment: .leading)
        .contentShape(.rect)
        .accessibilityAddTraits(.isButton)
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
  let project: Project?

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
        case .dismissed(let dismissal): NeedIcon(dismissal: dismissal).opacity(0.6)
        case .stack(_, let open):
          Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.muted)
            .rotationEffect(.degrees(open ? 90 : 0))
        case .fold: EmptyView()
        }
      }
      .frame(width: 17, height: 17)
      .padding(.leading, row.nested ? Space.md : 0)

      if let provider = row.ticket?.provider { ProviderMark(provider: provider, size: 12) }

      if let key = row.key {
        Text(key).font(.mono(12)).foregroundStyle(selected ? Palette.accent : Palette.dim).fixedSize()
      }

      if let project { ProjectIcon(project: project, size: 14).help(project.name) }

      Text("\(lead)\(row.title)").font(.system(size: 14)).foregroundStyle(Palette.text).lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)

      if let instance = row.need?.instance { InstanceBadge(instance: instance, size: 18) }

      if case .assigned(let candidate) = row.target { AssignedStart(candidate: candidate) }

      if case .stack(let stack, _) = row.target {
        CheckGlyph(state: stack.pulls.contains { $0.checks == .failed } ? .failed : stack.checks, size: 14)
      }
    }
    .frame(minHeight: Self.height - 2 * Space.xxs)
  }

  private var lead: Text {
    let action = if case .dismissed(let dismissal) = row.target { dismissal.lead } else { row.need?.needAction }

    return action.map { Text("\($0) ").fontWeight(.semibold) } ?? Text(verbatim: "")
  }
}

extension View {
  fileprivate func sidebarRow(chosen: Bool, focused: Bool, wash: Color? = nil) -> some View {
    padding(.horizontal, Space.xs)
      .background(wash ?? .clear, in: .rect(cornerRadius: Space.sm, style: .continuous))
      .rowHighlight(chosen: chosen, focused: focused, radius: Space.sm)
      .listRowInsets(EdgeInsets(top: 1, leading: 0, bottom: 1, trailing: 0))
      .listRowBackground(Color.clear)
  }
}
