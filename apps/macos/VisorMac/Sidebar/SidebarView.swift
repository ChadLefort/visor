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
          .padding(.bottom, SidebarPanel.headerTop)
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
    .environment(\.sidebarNarrow, openWidth < SidebarPanel.narrow)
    .frame(width: openWidth, alignment: .topLeading)
    .frame(maxHeight: .infinity, alignment: .topLeading)
    .background { SidebarArrival() }
    .ignoresSafeArea(.container, edges: .top)
    .blursUnderModal()
    // oxlint-disable-next-line visor/comments -- SidebarLayerHost sits above the split view's content, so the scrim the window draws behind modals doesn't reach it
    .sidebarModalScrim()
  }
}

private struct SidebarTree: View {
  private enum Panel: String { case settings, diff, code, browser, places }

  let search: SidebarSearch
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var reads = SidebarReads()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var opened = SidebarOpened()

  var body: some View {
    let sidebar = paneStore.sidebar
    let place = sidebar.place
    let settings = sidebar.settings
    let diff = settings ? nil : DiffSidebarStore.shared.current
    let browser = place == .sites && sidebar.path.isEmpty
    let panel: Panel =
      settings ? .settings : diff != nil ? .diff : place == .code ? .code : browser ? .browser : .places
    let shown = panel == .places ? place.rawValue : panel.rawValue

    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 0) {
        Spacer(minLength: 0)

        if panel == .places {
          SidebarTools(search: search, reads: reads, place: place)
          // oxlint-disable-next-line visor/comments -- the window's buttons sit in this header while the sidebar is open, so a narrow one gives up this gap before the tools reach them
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
        } else if panel == .code {
          CodeSidebar()
        } else if panel == .browser {
          BrowserSidebar(session: BrowserPlace.shared.model.session).padding(.horizontal, Space.xs)
        } else {
          SearchedConversations(
            search: search, reads: reads, opened: $opened, place: place, selected: selected(on: sidebar.path.last),
            starting: starting(on: sidebar.path.last)
          )
          .padding(.horizontal, Space.xs)
        }
      }
      .sidebarScroll(shown)
      .id(panel)
      .mounted(at: .sidebarList)

      if panel == .places || panel == .browser { SidebarFooter().mounted(at: .sidebarList) }
    }
    .transaction(value: panel) { $0.animation = nil }
    .animation(still ? nil : DeskMotion.fade, value: shown)
    .onChange(of: place) {
      search.query = ""
      search.chosen = []
      search.open = false
    }
  }

  private func starting(on page: Route?) -> String? {
    if case .newChat(let project)? = SidebarGoing.shared.page ?? page { project } else { nil }
  }

  private func selected(on page: Route?) -> String? {
    switch SidebarGoing.shared.page ?? page {
    case .conversation(let key)?: key
    case .pull(let repository, let number)?: SidebarRow.pullId(repository, number)
    case .jiraIssue(let key)?: SidebarRow.issueId(key)
    default: nil
    }
  }
}

private struct SidebarOpened {
  var folds: Set<SidebarTarget.Fold> = []
  var stacks: [String: Bool] = [:]
}

private struct SearchedConversations: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  let search: SidebarSearch
  let reads: SidebarReads
  @Binding var opened: SidebarOpened
  let place: Place
  let selected: String?
  let starting: String?
  @FocusState private var typing: Bool

  var body: some View {
    let scope = SidebarGroup.Scope(place)
    let found =
      scope.conversations && search.active
      ? SidebarFound(
        search, scope: scope, dashboard: app.dashboard, waiting: Set(app.live.needs.rows.compactMap(\.conversation)))
      : nil

    if search.open || search.active {
      SidebarSearchField(search: search, scope: scope, typing: $typing)
        .padding(.horizontal, Space.xs)
        .padding(.bottom, Space.xs)
        .onAppear { typing = true }
        .onChange(of: typing) { _, now in if !now && !search.active { search.open = false } }
    }
    ConversationGroups(
      found: found, place: place, search: search, reads: reads, opened: $opened, selected: selected, starting: starting
    )
    .onChange(of: keyboard.searching, initial: true) { _, asked in if asked { search.open = true } }
  }
}

private struct ConversationGroups: View {
  @Environment(AppModel.self) private var app
  @Environment(VimFocus.self) private var vimFocus
  let found: SidebarFound?
  let place: Place
  let search: SidebarSearch
  let reads: SidebarReads
  @Binding var opened: SidebarOpened
  let selected: String?
  let starting: String?
  @Environment(Keyboard.self) private var keyboard
  @AppStorage("sidebar.runs") private var runs = RunFolds()
  @AppStorage("sidebar.folded") private var folded = Folded()
  @AppStorage("sidebar.archived.open") private var archivedOpen = false
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var moves = RowMoves()
  @State private var projects = ProjectMoves()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var heldProject: String?
  @State private var cursor: String?

  var body: some View {
    #if DEBUG
      let _ = HitchMeter.body("ConversationGroups")
    #endif
    let dashboard = app.dashboard.map(moves.shown)
    let scoped = SidebarScoped(
      scope, search: search, reads: reads, app: app, viewing: selected, stacks: opened.stacks)
    let all = SidebarGroup.all(
      dashboard, needs: app.live.needs, scope: scope, projects: dashboard?.projects.map(projects.order),
      linked: app.group.now.flatMap(SidebarRow.working), own: scoped?.groups ?? [], unfolded: opened.folds, runs: runs,
      open: selected)
    let listed = found.map { Self.groups($0, under: all.first { $0.id == "needs" }) } ?? all
    let arranging = found == nil ? Arranging(groups: listed, dashboard: dashboard, moves: moves, app: app) : nil
    let groups = listed.filter { $0.project == nil || !folded.ids.contains(SidebarGroup.projectsHeading) }
    let archived = archivedGroup(dashboard)
    let rows = (groups + [archived].compactMap(\.self)).flatMap(\.rows)
    let stops = (groups + [archived].compactMap(\.self)).flatMap(stops)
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
        groupSection(group, active: active, ring: ring, rows: rows, arranging: arranging)
      }

      if found == nil, let scoped, let text = scoped.problem ?? scoped.empty {
        SidebarNote(text: text, color: scoped.problem == nil ? Palette.muted : Palette.red).selectionDisabled()
      }

      if let found, found.open.isEmpty, found.archived.isEmpty {
        SidebarNote(text: "No conversations match this search and filter.").selectionDisabled()
      }

      if let archived {
        groupSection(archived, active: active, ring: ring, rows: rows, arranging: nil)
      }
    }
    .listSelectionHidden()
    .vimListStops(VimListStops(all: stops, current: { cursor ?? selected }, land: { cursor = $0 }))
    .onKeyPress(.return) {
      guard let active else { return .ignored }

      if let group = (groups + [archived].compactMap(\.self)).first(where: { heading($0) == active }) {
        DeskMotion.panel { fold(group).wrappedValue.toggle() }
      } else {
        open(active, rows: rows)
      }

      return .handled
    }
    .onKeyPress(.space) {
      guard !keyboard.preferences.vim else { return .ignored }

      SidebarPeek.shared.toggle()

      return .handled
    }
    .onKeyPress(phases: [.down, .repeat]) { _ in move(active, among: arranging?.rows) }
    .onChange(of: active, initial: true) { _, next in
      SidebarPeek.shared.cursor(at: rows.first { $0.id == next }.flatMap(SidebarPeek.Subject.init))
    }
    .onChange(of: selected) { _, next in
      if !vimFocus.holdsCursor(in: .sidebar) { cursor = next }
    }
    .onChange(of: vimFocus.holdsCursor(in: .sidebar)) { _, showing in
      if !showing { cursor = selected }
    }
    .onChange(of: vimFocus.focusedArea) { _, area in
      guard area == .sidebar, !stops.contains(where: { $0.id == active }) else { return }

      cursor = (stops.first { !$0.heading } ?? stops.first)?.id
    }
    .task(id: archived != nil && archivedOpen) {
      if archived != nil, archivedOpen { await archivedPages.watch() }
    }
    .task(
      id: Reading(
        scope: scope, needs: app.live.needs.rows.map(\.id),
        cronRuns: scope == .crons ? SidebarReads.archivedRuns(app.dashboard) : [])
    ) {
      await reads.watch(scope, app)
    }
    .onChange(of: app.dashboard.map(RowMoves.Ordering.init)) { moves.settle($1) }
    .onChange(of: app.dashboard?.projects) { projects.settle() }
    .listStyle(.sidebar)
    // oxlint-disable-next-line visor/comments -- AppStorage hands the List the change outside the header animation
    .animation(still ? nil : DeskMotion.panel, value: folded.ids)
    .scrollContentBackground(.hidden)
    .environment(\.defaultMinListRowHeight, SidebarRowLabel.height)
    .contentMargins(.top, Space.sm, for: .scrollContent)
    .contentMargins(.bottom, Space.xl, for: .scrollContent)
    .scrollEdgeFades()
    .conversationPromptHost()
    .frame(maxHeight: .infinity)
    .focusSection()
  }

  @ViewBuilder
  private func groupSection(
    _ group: SidebarGroup, active: String?, ring: Bool, rows: [SidebarRow],
    arranging: Arranging?
  ) -> some View {
    let open = fold(group)

    if group.id == SidebarGroup.next {
      Section { rowList(group, open: true, active: active, ring: ring, rows: rows, arranging: nil) }
    } else {
      // oxlint-disable-next-line visor/comments -- AppKit's section chevron trails and shows on hover, so the header folds the rows; Section(isExpanded:) shows it whatever `collapsible` says
      Section {
        rowList(group, open: open.wrappedValue, active: active, ring: ring, rows: rows, arranging: arranging)
      } header: {
        SidebarHeader(
          group: group, open: open, order: arranging?.projects, moves: projects,
          active: group.rows.contains { $0.shows(selected) } || (starting != nil && group.project == starting),
          focused: ring && active == heading(group)
        )
        .projectReorderable(group, arranging, projects: projects, held: $heldProject)
        .pinLanding(group.id == SidebarGroup.pinned ? arranging?.rows : nil)
        .overlay(alignment: .bottom) {
          if let arranging, arranging.pinSlot == group.id { PinSlot(places: arranging.rows) }
        }
      }
      .collapsible(false)
    }
  }

  @ViewBuilder
  private func rowList(
    _ group: SidebarGroup, open: Bool, active: String?, ring: Bool, rows: [SidebarRow], arranging: Arranging?
  ) -> some View {
    let listed = listed(group, open: open)

    if !listed.isEmpty {
      let lines = NestLine.beside(listed)

      ForEach(listed) { row in
        let project = chatProject(row, in: group)
        let chosen = row.shows(selected)
        HStack(spacing: Space.xs) {
          SidebarRowItem(
            row: row, places: group.arranges && row.arranges ? arranging?.rows : nil,
            project: project)

          if let pill = row.runs, let key = row.ticket?.key {
            RunsPill(marks: pill.marks, open: pill.open) { DeskMotion.panel { runs[key] = !pill.open } }
          }

          trailing(row, in: group)
        }
        .sidebarRow(
          chosen: chosen, focused: ring && row.id == active, raised: group.id == SidebarGroup.next, line: lines[row.id]
        )
        .peeks(SidebarPeek.Subject(row), chosen: chosen)
        .selectionDisabled(row.target == .note)
        .onTapGesture {
          guard !chosen else { return }
          ListRowClick.handleTap {
            cursor = row.id
            self.open(row.id, rows: rows)
          }
        }
        .tag(row.id)
      }
    }
  }

  private func heading(_ group: SidebarGroup) -> String { "heading:\(group.id)" }

  private func fold(_ group: SidebarGroup) -> Binding<Bool> {
    found == nil && group.id == Self.archived ? $archivedOpen : $folded[open: group.id]
  }

  private func listed(_ group: SidebarGroup, open: Bool) -> [SidebarRow] {
    if open { group.rows } else if group.project != nil { group.rows.filter { $0.shows(selected) } } else { [] }
  }

  private func stops(_ group: SidebarGroup) -> [VimListStops.Stop] {
    let titled = group.id != SidebarGroup.next
    let rows = listed(group, open: !titled || fold(group).wrappedValue).filter { $0.target != .note }

    return (titled ? [VimListStops.Stop(id: heading(group), heading: true)] : [])
      + rows.map { VimListStops.Stop(id: $0.id) }
  }

  private func open(_ id: String?, rows: [SidebarRow]) {
    guard let row = rows.first(where: { $0.id == id }) else { return }

    SidebarPeek.shared.close()

    switch row.target {
    case .fold(.archived, _): Task { await archivedPages.more() }
    case .fold(let fold, let open):
      DeskMotion.panel { if open { opened.folds.remove(fold) } else { opened.folds.insert(fold) } }
    case .stack(let stack, let open): DeskMotion.panel { opened.stacks[stack.id] = !open }
    default: row.open(app, from: place)
    }
  }

  private func move(_ id: String?, among places: RowPlaces?) -> KeyPress.Result {
    let keys = keyboard.preferences.keys

    guard let id, let places, let chord = NSApp.currentEvent.flatMap(KeyChord.init) else { return .ignored }

    let up = keys.sequences("list.move-up").contains([chord])

    guard up || keys.sequences("list.move-down").contains([chord]), let step = places.step(id, by: up ? -1 : 1) else {
      return .ignored
    }

    step()

    return .handled
  }

  private func chatProject(_ row: SidebarRow, in group: SidebarGroup) -> Project? {
    guard let ticket = row.ticket, let project = app.project(at: ticket.repository) else { return nil }

    if found != nil { return group.id != "needs" && project.hasIcon ? project : nil }

    return group.project == nil && (project.hasIcon || project.tint != nil) ? project : nil
  }

  private var scope: SidebarGroup.Scope { SidebarGroup.Scope(place) }

  private static func groups(_ found: SidebarFound, under needs: SidebarGroup?) -> [SidebarGroup] {
    let count = found.open.count
    let listed = Set(needs?.rows.map(\.id) ?? [])

    let results = [
      SidebarGroup(
        id: "found", title: "\(count) \(count == 1 ? "conversation" : "conversations")",
        rows: found.open.map(SidebarRow.init).map { listed.contains($0.id) ? $0.again : $0 }),
      SidebarGroup(
        id: "archived", title: "Archived", rows: found.archived.map(SidebarRow.init), count: found.archived.count),
    ]
    .filter { $0.id == "found" || !$0.rows.isEmpty }

    return [needs].compactMap { $0 } + results
  }

  private static let archived = "archived"

  private var archivedPages: Pages<ArchivedPage> { app.queries[ChatsService.archivedPages()] }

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
      rowButton("Unsnooze \(ticket.summary)", symbol: "alarm.slash", hint: "Unsnooze") {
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
      .buttonStyle(RowButtonStyle())
      .foregroundStyle(Palette.muted)
      .frame(width: 22, height: 22)
      .contentShape(.rect)
      .hint(hint)
  }

  private struct Reading: Hashable {
    let scope: SidebarGroup.Scope
    let needs: [String]
    let cronRuns: [String]
  }
}

private struct SidebarHeader: View {
  @Environment(AppModel.self) private var app
  let group: SidebarGroup
  @Binding var open: Bool
  let order: [[String]]?
  let moves: ProjectMoves
  let active: Bool
  let focused: Bool

  var body: some View {
    let known = group.project.flatMap { path in app.dashboard?.projects?.first { $0.path == path } }
    let project = known ?? group.project.map(Project.init)

    Group {
      if let project {
        ProjectBar(project: project, known: known != nil, tally: open ? nil : group.tally, steps: steps(known)) {
          title(project)
        }
        .peeks(open ? nil : .project(project, group.inside ?? []), chosen: false)
      } else {
        HStack(spacing: Space.xs) {
          title(nil)

          Spacer(minLength: Space.xs)

          if !open, let tally = group.tally { TallyBadges(tally: tally) }

          action
        }
      }
    }
    .frame(minHeight: project == nil ? SidebarRowLabel.heading : SidebarRowLabel.height)
    .padding(.horizontal, Space.xs)
    .background(project?.wash(0.12) ?? .clear, in: .rect(cornerRadius: Space.sm, style: .continuous))
    .background(Palette.text.opacity(focused ? 0.08 : 0), in: .rect(cornerRadius: Space.sm, style: .continuous))
    .padding(.top, project == nil ? Space.sm : 0)
    .padding(.bottom, Space.xxs)
  }

  private func steps(_ project: Project?) -> [RowStep] {
    guard let project, let order else { return [] }

    return RowStep.both { by in
      Order.stepPlacement(order, project.path, by: by).map { placement in
        { moves.move(project, placement, in: order, app: app) }
      }
    }
  }

  private func title(_ project: Project?) -> some View {
    // oxlint-disable-next-line visor/comments -- a SwiftUI Button swallows the press that starts a List drag, so this is a tap and a project's name still lifts the group
    SidebarSectionLabel(
      project?.name ?? group.title, count: group.count, open: open, accent: project != nil && active
    ) {
      if let project { ProjectIcon(project: project, size: 16).frame(width: 17) }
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

  @ViewBuilder private var action: some View {
    switch group.id {
    case Dashboard.Section.chats:
      HeaderButton(title: "New chat", symbol: "plus") { app.newChat(NewChatRequest()) }
    case SidebarGroup.projectsHeading: AddProjectButton()
    case "assigned": HeaderButton(title: "Refresh", symbol: "arrow.clockwise") { Task { await app.refresh() } }
    default: EmptyView()
    }
  }
}

private struct Arranging {
  let rows: RowPlaces
  let projects: [[String]]
  let named: [Project]
  let pinSlot: String?

  init(groups: [SidebarGroup], dashboard: Dashboard?, moves: RowMoves, app: AppModel) {
    rows = RowPlaces(
      pinned: groups.first { $0.id == SidebarGroup.pinned }?.arranged ?? [],
      sections: groups.filter(\.isSection).map(\.arranged), moves: moves, app: app)
    projects = ProjectOrder.pinGroups(
      groups.compactMap(\.project),
      pinned: dashboard?.pinnedProjects ?? [])
    named = dashboard?.projects ?? []
    pinSlot =
      rows.pinned.isEmpty ? groups.first { $0.isSection || $0.id == SidebarGroup.projectsHeading }?.id : nil
  }
}

private struct PinSlot: View {
  let places: RowPlaces

  var body: some View {
    if places.pinning {
      SidebarSectionLabel("Pinned", count: 0, open: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Space.xs)
        .padding(.top, Space.sm)
        .padding(.bottom, Space.xs)
        .background(Palette.panelLight, in: .rect(cornerRadius: Space.sm, style: .continuous))
        .pinLanding(places)
    }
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

extension View {
  func sidebarRow(chosen: Bool, focused: Bool, raised: Bool = false, line: NestLine? = nil) -> some View {
    padding(.horizontal, Space.xs)
      .background(raised ? Palette.text.opacity(0.05) : .clear, in: .rect(cornerRadius: Space.sm, style: .continuous))
      .rowHighlight(chosen: chosen, focused: focused, radius: Space.sm)
      .padding(.leading, line == nil ? 0 : Space.lg)
      .overlay(alignment: .leading) {
        if let line {
          line.padding(.vertical, -1).padding(.leading, Space.xs + SidebarRowMark.width / 2)
        }
      }
      .listRowInsets(EdgeInsets(top: 1, leading: -2, bottom: 1, trailing: -Space.sm - 2))
      .listRowBackground(Color.clear)
  }
}
