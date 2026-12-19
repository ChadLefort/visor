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
  @State private var height: CGFloat = 900
  private static let rowHeight: CGFloat = 36

  var body: some View {
    let results = PaletteResults(app: app, query: query, search: search)
    let sections = (results.sections + commandSection).filter { scope.shows($0) }
    let entries = sections.flatMap(\.entries)
    let current = entries.first { $0.id == picked } ?? entries.first

    ZStack(alignment: .top) {
      ModalScrim(label: "Close Go to") { close() }

      VStack(spacing: 0) {
        field(entries, current: current)

        scopes.padding(.bottom, Space.sm)

        Rectangle().fill(Palette.text.opacity(0.1)).frame(height: 1)

        ScrollViewReader { scroller in
          ScrollView {
            list(sections, current: current, results: results)
          }
          .contentMargins(.bottom, Space.xl, for: .scrollContent)
          .frame(maxHeight: min(520, height * 0.5))
          .fixedSize(horizontal: false, vertical: true)
          .mask {
            VStack(spacing: 0) {
              Color.black
              LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom).frame(height: Space.xl)
            }
          }
          .onChange(of: current?.id) { _, id in if let id { scroller.scrollTo(id) } }
        }

        Rectangle().fill(Palette.text.opacity(0.1)).frame(height: 1)

        footer(current)
      }
      .padding(Space.xs)
      .frame(width: 680)
      .background(Palette.panel, in: .rect(cornerRadius: Space.cardRadius))
      .background(Palette.bg, in: .rect(cornerRadius: Space.cardRadius))
      .overlay { RoundedRectangle(cornerRadius: Space.cardRadius).strokeBorder(Palette.text.opacity(0.1)) }.padding(
        .top, 96)
    }
    .onGeometryChange(for: CGFloat.self) {
      $0.size.height
    } action: {
      height = $0
    }
    .onAppear { typing = true }
    .task(id: query) { await search.run(query, app: app) }
    .onChange(of: query) { picked = nil }
    .onChange(of: scope) { picked = nil }
  }

  private var scopes: some View {
    let shown = PaletteScope.allCases.filter { $0.place.map(app.reachable) ?? true }

    return DeskSegments(label: "Search category", selection: $scope, choices: shown.map { ($0, $0.title) })
      .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func footer(_ current: PaletteEntry?) -> some View {
    HStack {
      Spacer()

      Button {
        if let current { run(current) }
      } label: {
        Label("Open", systemImage: "return").labelStyle(OpenLabelStyle())
      }
      .buttonStyle(BoardButtonStyle(prominent: true))
      .disabled(current == nil)
    }
    .padding(.top, Space.sm)
    .padding(.bottom, Space.xxs)
    .padding(.horizontal, Space.sm)
  }

  private func field(_ entries: [PaletteEntry], current: PaletteEntry?) -> some View {
    HStack(spacing: Space.sm) {
      Image(systemName: "magnifyingglass")
        .font(.system(size: 14))
        .foregroundStyle(Palette.muted)
        .frame(width: 20, height: 20)
        .accessibilityHidden(true)

      TextField("Go to a page, chat or ticket", text: $query)
        .textFieldStyle(.plain)
        .font(.system(size: 16))
        .focused($typing)
        .autocorrectionDisabled()
        .onSubmit { if let current { run(current) } }
        .onKeyPress(.downArrow) { step(1, entries, from: current) }
        .onKeyPress(.upArrow) { step(-1, entries, from: current) }
        .onKeyPress(keys: [.tab]) { press in cycle(press.modifiers.contains(.shift) ? -1 : 1) }
        .onKeyPress(.escape) {
          close()

          return .handled
        }
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isSearchField)
    }
    .padding(.horizontal, Space.sm)
    .frame(height: 48)
  }

  private func list(_ sections: [PaletteSection], current: PaletteEntry?, results: PaletteResults) -> some View {
    LazyVStack(alignment: .leading, spacing: 2) {
      if sections.isEmpty {
        Text("Nothing matches \(query)").font(.system(size: 13)).foregroundStyle(Palette.dim).padding(Space.sm)
      }

      ForEach(sections, id: \.title) { section in
        Text(section.title)
          .font(.system(size: 12.5, weight: .medium))
          .foregroundStyle(Palette.dim)
          .accessibilityAddTraits(.isHeader)
          .padding(.horizontal, Space.sm)
          .padding(.top, section.title == sections.first?.title ? Space.xs : Space.md)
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
    .padding(.top, Space.xxs)
    .padding(.bottom, Space.xs)
  }

  private func row(_ entry: PaletteEntry, highlighted: Bool, results: PaletteResults) -> some View {
    HStack(spacing: Space.sm) {
      mark(entry).frame(width: 20, height: 20).accessibilityHidden(true)

      Text(results.lit(entry.label)).font(.system(size: 14)).foregroundStyle(Palette.text).lineLimit(1)

      Spacer(minLength: Space.xs)

      if let detail = entry.detail {
        if entry.id.hasPrefix(Self.command) {
          KeyCap(text: detail)
        } else {
          Text(detail).font(.system(size: 12.5)).foregroundStyle(Palette.dim).lineLimit(1)
        }
      }
    }
    .padding(.horizontal, Space.sm)
    .frame(minHeight: Self.rowHeight)
    .background(fill(highlighted: highlighted, hovered: hovered == entry.id), in: .rect(cornerRadius: Space.rowRadius))
    .contentShape(.rect)
  }

  private func fill(highlighted: Bool, hovered: Bool) -> Color {
    highlighted ? Palette.accent.opacity(0.16) : Palette.text.opacity(hovered ? 0.05 : 0)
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

  private var commandSection: [PaletteSection] {
    let keyboard = commands.keyboard
    let ids = [
      "leader.go-composer", "app.details", "app.sidebar", "app.focus", "app.filter", "mac.back", "mac.forward",
      "leader.keys",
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

    let shown = entries.filter { typed.isEmpty || $0.label.localizedStandardContains(typed) }

    return shown.isEmpty ? [] : [PaletteSection(title: "Commands", entries: shown)]
  }

  private static let command = "command:"

  private func step(_ by: Int, _ entries: [PaletteEntry], from current: PaletteEntry?) -> KeyPress.Result {
    guard !entries.isEmpty else { return .ignored }

    let index = current.flatMap { now in entries.firstIndex { $0.id == now.id } } ?? 0

    picked = entries[min(max(index + by, 0), entries.count - 1)].id

    return .handled
  }

  private func cycle(_ by: Int) -> KeyPress.Result {
    let shown = PaletteScope.allCases.filter { $0.place.map(app.reachable) ?? true }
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

private struct OpenLabelStyle: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: Space.xs) {
      configuration.title
      configuration.icon.font(.system(size: 12, weight: .semibold))
    }
  }
}

private enum PaletteScope: CaseIterable {
  case all, chats, tickets, projects, jira, github, actions

  var title: String {
    switch self {
    case .all: "All"
    case .chats: "Chats"
    case .tickets: "Tickets"
    case .projects: "Projects"
    case .jira: "Jira"
    case .github: "GitHub"
    case .actions: "Actions"
    }
  }

  var place: Place? {
    switch self {
    case .jira: .jira
    case .github: .github
    default: nil
    }
  }

  func shows(_ section: PaletteSection) -> Bool {
    switch self {
    case .all: true
    case .chats: ["Recent chats", "Chats", "This chat", "Linked", "Archived"].contains(section.title)
    case .tickets: ["Tickets", "This conversation", "Archived"].contains(section.title)
    case .projects: section.title == "Projects"
    case .jira: section.title == "Jira"
    case .github: section.title == "GitHub"
    case .actions: ["Actions", "Go to", "Commands"].contains(section.title)
    }
  }
}
