import SwiftUI
import VisorKit

struct CommandPalette: View {
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  let commands: KeyCommands
  @State private var query = ""
  @State private var picked: String?
  @State private var scope = PaletteScope.all
  @FocusState private var typing: Bool
  @State private var height: CGFloat = 900
  @State private var acting = false
  @State private var promptHost = ConversationPromptHost()
  @State private var model: PaletteModel
  private static let rowHeight: CGFloat = 36
  private static let width: CGFloat = 760

  init(commands: KeyCommands) {
    self.commands = commands
    _model = State(initialValue: PaletteModel(commands: commands))
  }

  var body: some View {
    #if DEBUG
      let _ = HitchMeter.body("CommandPalette")
    #endif
    model.commands = commands
    let current = model.current(picked: picked)

    return ZStack(alignment: .top) {
      ModalScrim(label: "Close Go to") { close() }

      VStack(spacing: 0) {
        field()

        PaletteScopes(scope: $scope, shown: shownScopes)

        Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)

        ScrollViewReader { scroller in
          ScrollView {
            list(model.sections, current: current)
          }
          .contentMargins(.bottom, Space.xl, for: .scrollContent)
          .scrollEdgeFades()
          .onChange(of: current?.id) { _, id in if let id { scroller.scrollTo(id) } }
        }
        .frame(maxHeight: .infinity)

        PaletteBar(primary: current.map(primary), acting: $acting) {
          if let entry = model.current(picked: picked) { run(entry) }
        }
      }
      .overlay(alignment: .bottomTrailing) {
        PaletteActions(acting: $acting) {
          if let current { actions(for: current) }
        }
      }
      .animation(DeskMotion.hover, value: acting)
      .frame(width: Self.width, height: PaletteFrame.height(in: height))
      .glassPanel(radius: Space.xl)
      .padding(.top, PaletteFrame.top(in: height))
      .conversationPromptHost(promptHost)
    }
    .background { PaletteSourceSync(model: model) }
    .onGeometryChange(for: CGFloat.self) {
      $0.size.height
    } action: {
      height = $0
    }
    .ignoresSafeArea()
    .takesWindowFocus { typing = true }
    .task(id: PaletteSearchKey(query: query, reach: shownScopes)) { await model.search.run(query, app: app) }
    .onChange(of: query) { _, next in
      picked = nil
      acting = false
      model.setQuery(next, app: app)
    }
    .onChange(of: scope) { _, next in
      picked = nil
      model.setScope(next, app: app)
    }
    .onChange(of: shownScopes) { _, shown in
      if !shown.contains(scope) { scope = .all }
    }
  }

  private var shownScopes: [PaletteScope] {
    PaletteScope.allCases.filter { $0.place.map(app.reachable) ?? true }
  }

  private func field() -> some View {
    let vimMode: PromptMode? = typing && keyboard.preferences.vim ? TextVim.shared.mode : nil

    return HStack(spacing: Space.sm) {
      Image(systemName: "magnifyingglass")
        .font(.system(size: 17))
        .foregroundStyle(Palette.muted)
        .frame(width: 20, height: 20)
        .accessibilityHidden(true)

      TextField("Search Visor…", text: $query)
        .textFieldStyle(.plain)
        .font(.system(size: 18))
        .focused($typing)
        .autocorrectionDisabled()
        // oxlint-disable-next-line visor/comments -- SwiftUI on macOS 27 keeps TextField's initial onSubmit closure
        .onSubmit { if let entry = model.current(picked: picked) { run(entry) } }
        .onKeyPress(.downArrow) { step(1, from: model.current(picked: picked)) }
        .onKeyPress(.upArrow) { step(-1, from: model.current(picked: picked)) }
        .onKeyPress(keys: [.tab]) { press in cycle(press.modifiers.contains(.shift) ? -1 : 1) }
        .onKeyPress(keys: ["k"]) { press in
          guard press.modifiers == .command, model.current(picked: picked) != nil else { return .ignored }

          acting.toggle()

          return .handled
        }
        .onKeyPress(.escape) {
          if acting { acting = false } else { close() }

          return .handled
        }
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isSearchField)
    }
    .padding(.horizontal, Space.md)
    .frame(height: 56)
    .vimFieldRing(
      mode: vimMode,
      in: UnevenRoundedRectangle(
        topLeadingRadius: Space.xl, bottomLeadingRadius: 0, bottomTrailingRadius: 0, topTrailingRadius: Space.xl,
        style: .continuous)
    )
    .vimTextField(
      TextVimRegistration(
        kind: .picker, multiline: false, styled: true,
        onPickerMove: { move, count in pickerMove(move, count: count, from: model.current(picked: picked)) },
        onPickerClose: { if acting { acting = false } else { close() } })
    )
  }

  private func pickerMove(_ move: PromptAction.Move, count: Int?, from current: PaletteEntry?) {
    let entries = model.entries

    guard !entries.isEmpty else { return }

    let steps = count ?? 1

    switch move {
    case .down: _ = step(steps, from: current)
    case .up: _ = step(-steps, from: current)
    case .first: picked = entries[min(max(steps - 1, 0), entries.count - 1)].id
    case .last: picked = entries[count.map { min(max($0 - 1, 0), entries.count - 1) } ?? (entries.count - 1)].id
    }
  }

  private func list(_ sections: [PaletteSection], current: PaletteEntry?) -> some View {
    LazyVStack(alignment: .leading, spacing: 0) {
      if sections.isEmpty {
        PaletteEmpty(query: query, search: model.search).padding(.horizontal, Space.md).padding(.vertical, Space.sm)
      }

      ForEach(sections, id: \.title) { section in
        Text(section.title)
          .font(.desk(.caption))
          .foregroundStyle(Palette.dim)
          .accessibilityAddTraits(.isHeader)
          .padding(.horizontal, Space.md)
          .padding(.top, section.title == sections.first?.title ? Space.sm : Space.md)
          .padding(.bottom, Space.xxs)

        if let note = section.note {
          Text(note).font(.desk(.caption)).foregroundStyle(Palette.dim).padding(.horizontal, Space.md)
            .padding(.vertical, Space.xs)
        }

        ForEach(section.entries) { entry in
          actions(
            Button {
              run(entry)
            } label: {
              row(entry, highlighted: entry.id == current?.id)
            }
            .buttonStyle(.plain),
            for: entry
          )
          .id(entry.id)
        }
      }
    }
  }

  private func row(_ entry: PaletteEntry, highlighted: Bool) -> some View {
    HStack(spacing: Space.sm) {
      mark(entry).frame(width: 18, height: 18).accessibilityHidden(true)

      Group {
        if let lit = entry.litLabel {
          Text(lit)
        } else {
          Text(entry.label)
        }
      }
      .font(.desk(.row))
      .foregroundStyle(Palette.text)
      .lineLimit(1)

      Spacer(minLength: Space.xs)

      if let detail = entry.detail {
        if entry.id.hasPrefix(PaletteModel.commandPrefix) {
          KeyCap(text: detail)
        } else {
          Text(detail).font(.desk(.row)).foregroundStyle(Palette.muted).lineLimit(1)
        }
      }
    }
    .padding(.horizontal, Space.md - Space.xs)
    .frame(minHeight: Self.rowHeight)
    .rowHighlight(chosen: highlighted, focused: highlighted && keyboard.preferences.vim, radius: Space.sm)
    .padding(.horizontal, Space.xs)
  }

  private func primary(_ entry: PaletteEntry) -> String {
    entry.id.hasPrefix(PaletteModel.commandPrefix) ? "Run" : "Open"
  }

  @ViewBuilder
  private func actions(for entry: PaletteEntry) -> some View {
    Button(primary(entry), systemImage: "arrow.up.forward.square") { run(entry) }

    if case .status(let item) = entry.mark {
      Divider()
      ConversationActionItems(item: item) { promptHost.ask($0, for: item, on: entry.id) }
    }
  }

  @ViewBuilder
  private func actions(_ button: some View, for entry: PaletteEntry) -> some View {
    if case .status(let item) = entry.mark {
      button.itemActions {
        ConversationActionItems(item: item) { promptHost.ask($0, for: item, on: entry.id) }
      } preview: {
        ConversationGlance(item: item)
      }
      .conversationPromptAnchor(entry.id)
    } else {
      button.itemActions {
        Button("Open", systemImage: "arrow.up.forward.square") { run(entry) }
      }
    }
  }

  @ViewBuilder
  private func mark(_ entry: PaletteEntry) -> some View {
    if let instance = entry.instance {
      InstanceBadge(instance: instance, size: 18)
    } else {
      switch entry.mark {
      case .status(let item): StatusIcon(ticket: item)
      case .brand(let brand):
        brand.image.resizable().scaledToFit().frame(width: 16, height: 16).foregroundStyle(Palette.muted)
      case .symbol(let symbol): Image(systemName: symbol).font(.system(size: 14)).foregroundStyle(Palette.muted)
      case .project(let project): ProjectIcon(project: project, size: 16)
      case nil: Color.clear
      }
    }
  }

  private func step(_ by: Int, from current: PaletteEntry?) -> KeyPress.Result {
    guard let next = model.step(by: by, from: current) else { return .ignored }

    picked = next.id

    return .handled
  }

  private func cycle(_ by: Int) -> KeyPress.Result {
    let shown = shownScopes
    let index = shown.firstIndex(of: scope) ?? 0

    scope = shown[(index + by + shown.count) % shown.count]

    return .handled
  }

  private func run(_ entry: PaletteEntry) {
    close()
    entry.run()
  }

  private func close() { app.paletteOpen = false }
}

struct PaletteEmpty: View {
  let query: String
  let search: PaletteSearch

  var body: some View {
    if search.searching(query) {
      LoadingRing(size: .small, tint: Palette.dim)
    } else {
      Text("Nothing matches \(query)").font(.desk(.body)).foregroundStyle(Palette.dim)
    }
  }
}

private struct PaletteSearchKey: Equatable {
  let query: String
  let reach: [PaletteScope]
}

private struct PaletteSourceSync: View {
  @Environment(AppModel.self) private var app
  let model: PaletteModel

  var body: some View {
    Color.clear
      .onAppear { model.load(app: app) }
      .onChange(of: app.dashboard?.conversations) { _, _ in model.takeChats(app: app) }
      .onChange(of: app.dashboard?.projects) { _, _ in model.rebuild(app: app) }
      .onChange(of: app.dashboard?.pins) { _, _ in model.rebuild(app: app) }
      .onChange(of: app.viewing == nil) { _, _ in model.refreshCommands(app: app) }
      .onChange(of: model.keyboard.preferences.vim) { _, _ in model.refreshCommands(app: app) }
      .onChange(of: app.group.now) { _, _ in model.rebuild(app: app) }
      .onChange(of: app.group.link?.others) { _, _ in model.rebuild(app: app) }
      .onChange(of: app.live.needs.rows.count) { _, _ in model.rebuild(app: app) }
      .onChange(of: app.path.last) { _, _ in model.rebuild(app: app) }
      .onChange(of: model.search.revision) { _, _ in model.rebuild(app: app) }
      .onChange(of: PaletteScope.allCases.compactMap(\.place).map(app.reachable)) { _, _ in model.rebuild(app: app) }
  }
}

@Observable @MainActor
private final class PaletteModel {
  static let commandPrefix = "command:"
  private static let offered = [
    (id: "leader.keys", symbol: "keyboard"),
    (id: "app.find-files", symbol: "doc.text.magnifyingglass"),
    (id: "app.search-code", symbol: "text.magnifyingglass"),
    (id: "leader.go-composer", symbol: "character.cursor.ibeam"),
    (id: "app.details", symbol: "sidebar.right"),
    (id: "app.diff", symbol: "plus.forwardslash.minus"),
    (id: "leader.git-history", symbol: "clock.arrow.circlepath"),
    (id: "leader.go-git", symbol: "arrow.triangle.branch"),
    (id: "app.browser", symbol: "globe"),
    (id: "app.sidebar", symbol: "sidebar.left"),
    (id: "app.focus", symbol: "arrow.up.left.and.arrow.down.right"),
    (id: "app.filter", symbol: "line.3.horizontal.decrease"),
    (id: "mac.back", symbol: "chevron.left"),
    (id: "mac.forward", symbol: "chevron.right"),
    (id: "panes.new-pane", symbol: "plus"),
    (id: "panes.new-tab", symbol: "plus.rectangle.on.rectangle"),
    (id: "panes.split-right", symbol: "rectangle.split.2x1"),
    (id: "panes.split-down", symbol: "rectangle.split.1x2"),
    (id: "panes.change-content", symbol: "rectangle.on.rectangle"),
    (id: "panes.close", symbol: "xmark"),
    (id: "panes.rename-tab", symbol: "pencil"),
    (id: "panes.close-tab", symbol: "xmark.rectangle"),
  ]

  @ObservationIgnored var commands: KeyCommands
  @ObservationIgnored let search = PaletteSearch()
  private(set) var sections: [PaletteSection] = []
  private(set) var entries: [PaletteEntry] = []

  @ObservationIgnored private var query = ""
  @ObservationIgnored private var scope = PaletteScope.all
  @ObservationIgnored private var sortedOpen: [Ticket] = []
  @ObservationIgnored private var cachedCommands: [PaletteEntry] = []
  @ObservationIgnored private var indexById: [String: Int] = [:]

  var keyboard: Keyboard { commands.keyboard }

  init(commands: KeyCommands) {
    self.commands = commands
  }

  func load(app: AppModel) {
    cachedCommands = buildCommands(app: app)
    takeChats(app: app)
  }

  func takeChats(app: AppModel) {
    sortedOpen = (app.dashboard?.conversations ?? []).filter { !$0.isArchived }.newestFirst
    rebuild(app: app)
  }

  func refreshCommands(app: AppModel) {
    cachedCommands = buildCommands(app: app)
    rebuild(app: app)
  }

  func setQuery(_ next: String, app: AppModel) {
    let typed = next.trimmingCharacters(in: .whitespaces)

    guard typed != query else { return }

    query = typed
    rebuild(app: app)
  }

  func setScope(_ next: PaletteScope, app: AppModel) {
    scope = next
    rebuild(app: app)
  }

  func current(picked: String?) -> PaletteEntry? {
    if let picked, let index = indexById[picked], entries.indices.contains(index) {
      return entries[index]
    }

    return entries.first
  }

  func step(by delta: Int, from current: PaletteEntry?) -> PaletteEntry? {
    guard !entries.isEmpty else { return nil }

    let index = current.flatMap { indexById[$0.id] } ?? 0

    return entries[min(max(index + delta, 0), entries.count - 1)]
  }

  func rebuild(app: AppModel) {
    guard app.paletteOpen else { return }

    let results = PaletteResults(app: app, query: query, search: search, preSortedOpen: sortedOpen)
    let merged = withCommands(results.sections, typed: query)
    let filtered = merged.filter { scope.shows($0) }
    let flat = filtered.flatMap(\.entries)
    var index: [String: Int] = [:]
    index.reserveCapacity(flat.count)

    for (offset, entry) in flat.enumerated() {
      index[entry.id] = offset
    }

    sections = filtered
    entries = flat
    indexById = index
  }

  private func withCommands(_ sections: [PaletteSection], typed: String) -> [PaletteSection] {
    let matched: [PaletteEntry]

    if typed.isEmpty {
      matched = cachedCommands
    } else {
      matched = cachedCommands.compactMap { entry in
        guard entry.label.localizedStandardContains(typed) else { return nil }

        var highlighted = entry
        highlighted.litLabel = PaletteResults.lit(entry.label, matching: typed)

        return highlighted
      }
    }

    guard !matched.isEmpty else { return sections }

    guard let at = sections.firstIndex(where: { $0.kind == .actions }) else {
      return sections + [PaletteSection(kind: .actions, entries: matched)]
    }

    var merged = sections
    merged[at] = PaletteSection(kind: .actions, entries: sections[at].entries + matched, note: sections[at].note)

    return merged
  }

  private func buildCommands(app: AppModel) -> [PaletteEntry] {
    let keyboard = commands.keyboard
    var built: [PaletteEntry] = Self.offered.compactMap { id, symbol in
      guard let action = KeyMap.action(id), let command = commands.command(id), command.enabled else { return nil }

      return PaletteEntry(
        id: Self.commandPrefix + id, label: action.label, detail: commands.labels(id).first, mark: .symbol(symbol)
      ) {
        command.run()
      }
    }
    let vim = keyboard.preferences.vim

    if app.viewing == nil {
      built.append(
        PaletteEntry(
          id: Self.commandPrefix + "vim", label: vim ? "Turn Vim keys off" : "Turn Vim keys on",
          mark: .symbol("keyboard")
        ) {
          Task { await keyboard.setVim(!vim, app: app) }
        })
    }

    return built
  }
}
