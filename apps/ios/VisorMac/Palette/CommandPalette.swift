import SwiftUI
import VisorKit

struct CommandPalette: View {
  @Environment(AppModel.self) private var app
  let commands: KeyCommands
  @State private var query = ""
  @State private var search = PaletteSearch()
  @State private var picked: String?
  @State private var scope = PaletteScope.all
  @FocusState private var typing: Bool
  @State private var hovered: String?
  @State private var frame = CGRect(x: 0, y: 0, width: 1440, height: 900)
  @State private var acting = false
  @State private var prompt: ConversationPrompt?
  @State private var prompted: Ticket?
  private static let rowHeight: CGFloat = 36
  private static let width: CGFloat = 760

  var body: some View {
    let results = PaletteResults(app: app, query: query, search: search)
    let sections = withCommands(results.sections).filter { scope.shows($0) }
    let entries = sections.flatMap(\.entries)
    let current = entries.first { $0.id == picked } ?? entries.first

    ZStack(alignment: .top) {
      ModalScrim(label: "Close Go to") { close() }

      VStack(spacing: 0) {
        field(entries, current: current)

        PaletteScopes(scope: $scope, shown: shownScopes)

        Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)

        ScrollViewReader { scroller in
          ScrollView {
            list(sections, current: current, results: results)
          }
          .contentMargins(.bottom, Space.xl, for: .scrollContent)
          .fadesAtFoot()
          .onChange(of: current?.id) { _, id in if let id { scroller.scrollTo(id) } }
        }
        .frame(maxHeight: .infinity)

        PaletteBar(primary: current.map(primary), acting: $acting) {
          if let current { run(current) }
        }
      }
      .overlay(alignment: .bottomTrailing) {
        PaletteActions(acting: $acting) {
          if let current { actions(for: current) }
        }
      }
      .animation(DeskMotion.hover, value: acting)
      .frame(width: Self.width, height: PaletteFrame.height(in: frame.maxY))
      .glassPanel(radius: Space.xl, tint: 0.9)
      .padding(.top, PaletteFrame.top(in: frame.maxY))
      .modifier(PalettePrompts(item: prompted, prompt: $prompt))
    }
    .ignoresSafeArea()
    .onGeometryChange(for: CGRect.self) {
      $0.frame(in: .global)
    } action: {
      frame = $0
    }
    .takesWindowFocus { typing = true }
    #if DEBUG
      .showsForCapture("palette-actions") { acting = true }
    #endif
    .task(id: query) { await search.run(query, app: app) }
    .onChange(of: query) {
      picked = nil
      acting = false
    }
    .onChange(of: scope) { picked = nil }
  }

  private var shownScopes: [PaletteScope] {
    PaletteScope.allCases.filter { $0.place.map(app.reachable) ?? true }
  }

  private func field(_ entries: [PaletteEntry], current: PaletteEntry?) -> some View {
    HStack(spacing: Space.sm) {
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
        .onSubmit { if let current { run(current) } }
        .onKeyPress(.downArrow) { step(1, entries, from: current) }
        .onKeyPress(.upArrow) { step(-1, entries, from: current) }
        .onKeyPress(keys: [.tab]) { press in cycle(press.modifiers.contains(.shift) ? -1 : 1) }
        .onKeyPress(keys: ["k"]) { press in
          guard press.modifiers == .command, current != nil else { return .ignored }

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
  }

  private func list(_ sections: [PaletteSection], current: PaletteEntry?, results: PaletteResults) -> some View {
    LazyVStack(alignment: .leading, spacing: 0) {
      if sections.isEmpty {
        Text("Nothing matches \(query)").font(.system(size: 13)).foregroundStyle(Palette.dim).padding(Space.sm)
      }

      ForEach(sections, id: \.title) { section in
        Text(section.title)
          .font(.system(size: 12))
          .foregroundStyle(Palette.dim)
          .accessibilityAddTraits(.isHeader)
          .padding(.horizontal, Space.xs)
          .padding(.top, section.title == sections.first?.title ? Space.xs : Space.sm)
          .padding(.bottom, Space.xxs)

        if let note = section.note {
          Text(note).font(.system(size: 12)).foregroundStyle(Palette.dim).padding(.horizontal, Space.sm)
            .padding(.vertical, Space.xs)
        }

        ForEach(section.entries) { entry in
          actions(
            Button {
              run(entry)
            } label: {
              row(entry, highlighted: entry.id == current?.id, results: results)
            }
            .buttonStyle(.plain),
            for: entry
          )
          // oxlint-disable-next-line visor/comments -- AppKit reports hover for a pointer resting where a view appears
          // Hovering only lights a row: AppKit reports hover for a pointer resting where the palette opens.
          .onHover { hovered = $0 ? entry.id : hovered == entry.id ? nil : hovered }
          .id(entry.id)
        }
      }
    }
    .padding(.horizontal, Space.xs)
    .padding(.top, Space.xxs)
    .padding(.bottom, Space.xs)
  }

  private func row(_ entry: PaletteEntry, highlighted: Bool, results: PaletteResults) -> some View {
    HStack(spacing: Space.sm) {
      mark(entry).frame(width: 18, height: 18).accessibilityHidden(true)

      Text(results.lit(entry.label)).font(.system(size: 14)).foregroundStyle(Palette.text).lineLimit(1)

      Spacer(minLength: Space.xs)

      if let detail = entry.detail {
        if entry.id.hasPrefix(Self.command) {
          KeyCap(text: detail)
        } else {
          Text(detail).font(.system(size: 14)).foregroundStyle(Palette.muted).lineLimit(1)
        }
      }
    }
    .padding(.horizontal, Space.xs)
    .frame(minHeight: Self.rowHeight)
    .background(fill(highlighted: highlighted, hovered: hovered == entry.id), in: .rect(cornerRadius: Space.sm))
    .contentShape(.rect)
  }

  private func fill(highlighted: Bool, hovered: Bool) -> Color {
    Palette.text.opacity(highlighted ? 0.08 : hovered ? 0.04 : 0)
  }

  private func primary(_ entry: PaletteEntry) -> String {
    entry.id.hasPrefix(Self.command) ? "Run" : "Open"
  }

  @ViewBuilder
  private func actions(for entry: PaletteEntry) -> some View {
    Button(primary(entry), systemImage: "arrow.up.forward.square") { run(entry) }

    if case .status(let item) = entry.mark {
      Divider()
      ConversationActionItems(item: item) {
        prompted = item
        prompt = $0
      }
    }
  }

  @ViewBuilder
  private func actions(_ button: some View, for entry: PaletteEntry) -> some View {
    if case .status(let item) = entry.mark {
      button.conversationMenu(item)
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
      case .brand(let brand): brand.image.resizable().scaledToFit().frame(width: 16, height: 16)
      case .symbol(let symbol): Image(systemName: symbol).font(.system(size: 14)).foregroundStyle(Palette.muted)
      case nil: Color.clear
      }
    }
  }

  private func withCommands(_ sections: [PaletteSection]) -> [PaletteSection] {
    let entries = commandEntries

    guard !entries.isEmpty else { return sections }

    guard let at = sections.firstIndex(where: { $0.title == "Actions" }) else {
      return sections + [PaletteSection(title: "Actions", entries: entries)]
    }

    var merged = sections
    merged[at] = PaletteSection(title: "Actions", entries: sections[at].entries + entries, note: sections[at].note)

    return merged
  }

  private var commandEntries: [PaletteEntry] {
    let keyboard = commands.keyboard
    let ids = [
      "leader.keys", "app.find-files", "app.search-code", "leader.go-composer", "app.details", "app.sidebar",
      "app.focus", "app.filter", "mac.back", "mac.forward",
    ]
    let typed = query.trimmingCharacters(in: .whitespaces)
    var entries: [PaletteEntry] = ids.compactMap { id in
      guard let action = KeyMap.action(id), let command = commands.command(id), command.enabled else { return nil }

      return PaletteEntry(
        id: Self.command + id, label: action.label, detail: commands.labels(id).first, mark: .symbol("command")
      ) {
        command.run()
      }
    }
    let vim = keyboard.preferences.vim

    if app.viewing == nil {
      entries.append(
        PaletteEntry(
          id: Self.command + "vim", label: vim ? "Turn Vim keys off" : "Turn Vim keys on", mark: .symbol("keyboard")
        ) {
          Task { await keyboard.setVim(!vim, app: app) }
        })
    }

    return entries.filter { typed.isEmpty || $0.label.localizedStandardContains(typed) }
  }

  private static let command = "command:"

  private func step(_ by: Int, _ entries: [PaletteEntry], from current: PaletteEntry?) -> KeyPress.Result {
    guard !entries.isEmpty else { return .ignored }

    let index = current.flatMap { now in entries.firstIndex { $0.id == now.id } } ?? 0

    picked = entries[min(max(index + by, 0), entries.count - 1)].id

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
