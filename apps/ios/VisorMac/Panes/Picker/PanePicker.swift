import SwiftUI
import VisorKit

struct PanePicker: View {
  private static let tiled: CGFloat = 480
  private static let hinted: CGFloat = 420
  private static let tall: CGFloat = 480
  private static let roomy = CGSize(width: 360, height: 300)

  let model: PaneModel
  let focused: Bool
  @Environment(AppModel.self) private var app
  @State private var size = CGSize.zero
  @State private var query = ""
  @State private var selected = ""
  @State private var column = 0
  @State private var hovered: String?
  @State private var search = PaletteSearch()
  @State private var detached: [PaneShell] = []
  @FocusState private var typing: Bool

  var body: some View {
    Group {
      if focused { picker } else { PaneWaiting(reason: model.gone) }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .onGeometryChange(for: CGSize.self) {
      $0.size
    } action: {
      size = $0
    }
  }

  private var term: String { String(query.drop { $0 == " " || $0 == "#" }) }

  private var small: Bool { size.width < Self.roomy.width || size.height < Self.roomy.height }

  private var picker: some View {
    let shown = Shown(
      sections: PanePickerSource(app: app, pane: model, query: term, search: search, detached: detached).sections,
      tiled: term.isEmpty && size.width >= Self.tiled)
    let current = shown.entries.first { $0.id == selected } ?? shown.entries.first
    let waiting = small && query.isEmpty

    return VStack(alignment: .leading, spacing: 0) {
      field(shown, current: current)
        .frame(height: waiting ? 1 : nil, alignment: .top)
        .clipped()
        .opacity(waiting ? 0 : 1)
        .accessibilityHidden(waiting)

      if waiting {
        PaneWaiting(reason: model.gone)
      } else {
        if let gone = model.gone {
          Text(gone).font(.system(size: 12.5)).foregroundStyle(Palette.dim).lineLimit(1)
            .padding(.horizontal, 18).padding(.bottom, 8)
        }

        list(shown, current: current)

        if !small {
          PanePickerBar(origin: model.origin, wide: size.width >= Self.hinted) {
            if let current { open(current) }
          } cancel: {
            cancel()
          }
        }
      }
    }
    .onAppear { typing = true }
    .task { detached = await PaneStore.shared.detachedShells() }
    .task(id: term) { await search.run(term, app: app) }
    .onChange(of: query) {
      selected = ""
      model.choosing = !term.isEmpty
    }
    .onDisappear { model.choosing = false }
  }

  private func field(_ shown: Shown, current: PanePickerEntry?) -> some View {
    DeskSearchField(prompt: "What goes in this pane?", text: $query, width: nil, height: 44)
      .tint(Palette.accent)
      .focused($typing)
      .autocorrectionDisabled()
      .onKeyPress { press in pressed(press, shown, current: current) }
      .accessibilityAddTraits(.isSearchField)
      .padding([.horizontal, .top], 18 - ToolbarButtonStyle.itemGap)
      .padding(.bottom, 10)
  }

  private func list(_ shown: Shown, current: PanePickerEntry?) -> some View {
    ScrollViewReader { scroller in
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          if shown.sections.isEmpty {
            Text("Nothing matches \(term)").font(.system(size: 13)).foregroundStyle(Palette.dim)
              .padding(.horizontal, 18).padding(.top, 4)
          }

          ForEach(shown.sections) { section in
            PanePickerHeading(title: section.title).padding(.top, section.id == shown.sections.first?.id ? 4 : 14)

            if let note = section.note {
              Text(note).font(.system(size: 12.5)).foregroundStyle(Palette.dim).padding(.horizontal, 18)
                .padding(.top, 8)
            }

            if shown.tiled, section.title == PanePickerSource.places {
              PanePlaceGrid(entries: section.entries, selected: current?.id, hovered: $hovered) { open($0) }
                .padding(.horizontal, 18)
                .padding(.top, 10)
                .padding(.bottom, 4)
            } else {
              rows(section.entries, current: current)
            }
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
      .contentMargins(.bottom, Space.md, for: .scrollContent)
      .mask { if size.height >= Self.tall { Color.black.fadesAtFoot() } else { Color.black } }
      .onChange(of: current?.id) { _, id in if let id { scroller.scrollTo(id) } }
    }
    .frame(maxHeight: .infinity)
  }

  private func rows(_ entries: [PanePickerEntry], current: PanePickerEntry?) -> some View {
    let results = PaletteResults(app: app, query: term, search: search)

    return VStack(spacing: 0) {
      ForEach(entries) { entry in
        Button {
          open(entry)
        } label: {
          PanePickerRow(
            entry: entry, title: results.lit(entry.title), lit: entry.id == current?.id || entry.id == hovered)
        }
        .buttonStyle(.plain)
        .disabled(!entry.offered)
        .onHover { hovered = $0 ? entry.id : hovered == entry.id ? nil : hovered }
        .id(entry.id)
      }
    }
    .padding(.horizontal, 10)
    .padding(.vertical, 6)
  }

  // MARK: Keys

  private func pressed(_ press: KeyPress, _ shown: Shown, current: PanePickerEntry?) -> KeyPress.Result {
    let keys = Keyboard.shared.preferences.keys

    switch press.key {
    case .escape:
      if query.isEmpty { cancel() } else { query = "" }
    case .return:
      if let current { open(current, staying: press.modifiers.contains(.command)) }
    case .tab:
      swap(shown, from: current)
    case .delete where press.modifiers.contains(.command):
      guard let end = current?.end else { return .ignored }

      Task {
        await end()
        detached = await PaneStore.shared.detachedShells()
      }
    case .leftArrow: return move(.left, shown, from: current)
    case .rightArrow: return move(.right, shown, from: current)
    case .upArrow: return move(.up, shown, from: current)
    case .downArrow: return move(.down, shown, from: current)
    default:
      if let chord = KeyChord(press), keys.sequences("picker.next").contains([chord]) {
        return step(1, shown, from: current)
      }

      if let chord = KeyChord(press), keys.sequences("picker.previous").contains([chord]) {
        return step(-1, shown, from: current)
      }

      guard query.isEmpty, press.modifiers.isEmpty,
        let entry = shown.entries.first(where: { $0.digit == press.characters })
      else { return .ignored }

      open(entry)
    }

    return .handled
  }

  private func step(_ by: Int, _ shown: Shown, from current: PanePickerEntry?) -> KeyPress.Result {
    let entries = shown.entries

    guard let at = entries.firstIndex(where: { $0.id == current?.id }), entries.indices.contains(at + by) else {
      return .handled
    }

    selected = entries[at + by].id

    return .handled
  }

  private func move(_ side: PaneSide, _ shown: Shown, from current: PanePickerEntry?) -> KeyPress.Result {
    let columns = PanePlaceGrid.columns
    let tiles = shown.tiles

    guard let at = tiles.firstIndex(where: { $0.id == current?.id }) else {
      guard side.axis == .column else { return .ignored }

      let rows = shown.rows
      let to = (rows.firstIndex { $0.id == current?.id } ?? 0) + (side == .up ? -1 : 1)

      if rows.indices.contains(to) {
        selected = rows[to].id
      } else if to < 0, let tile = lowest(tiles) {
        selected = tile.id
      }

      return .handled
    }

    let stride = (side.axis == .row ? 1 : columns) * (side == .left || side == .up ? -1 : 1)
    var to = at + stride

    while tiles.indices.contains(to), !tiles[to].offered { to += stride }

    if tiles.indices.contains(to) {
      selected = tiles[to].id
      column = to % columns
    } else if side == .down, let first = shown.rows.first {
      selected = first.id
    }

    return .handled
  }

  private func lowest(_ tiles: [PanePickerEntry]) -> PanePickerEntry? {
    let columns = PanePlaceGrid.columns
    let start = (max(tiles.count, 1) - 1) / columns * columns

    return tiles.indices.contains(start + column) && tiles[start + column].offered
      ? tiles[start + column] : tiles.last(where: \.offered)
  }

  private func swap(_ shown: Shown, from current: PanePickerEntry?) {
    let onTiles = shown.tiles.contains { $0.id == current?.id }

    if let next = onTiles ? shown.rows.first : shown.tiles.first(where: \.offered) { selected = next.id }
  }

  // MARK: Opening

  private func open(_ entry: PanePickerEntry, staying: Bool = false) {
    guard entry.offered else { return }

    let store = PaneStore.shared
    let origin = model.origin?.pane

    store.focus(model.id, keys: false)
    entry.open()

    // oxlint-disable-next-line visor/comments -- the picker's field leaves the window with the keys
    // The field that had the keys is gone once the pane shows what was picked, so the pane takes them by name.
    Task { store.focus(staying ? origin ?? model.id : model.id) }
  }

  private func cancel() {
    if model.origin != nil { PaneStore.shared.cancelSplit(model.id) }
  }

  private struct Shown {
    let sections: [PanePickerSection]
    let tiled: Bool

    var entries: [PanePickerEntry] { sections.flatMap(\.entries).filter(\.offered) }

    var tiles: [PanePickerEntry] {
      tiled ? sections.first { $0.title == PanePickerSource.places }?.entries ?? [] : []
    }

    var rows: [PanePickerEntry] {
      let tiles = Set(tiles.map(\.id))

      return entries.filter { !tiles.contains($0.id) }
    }
  }
}

extension KeyChord {
  init?(_ press: KeyPress) {
    let held = press.modifiers
    let key = String(press.key.character).lowercased()

    guard !key.isEmpty else { return nil }

    self.init(
      mod: held.contains(.command), ctrl: held.contains(.control), alt: held.contains(.option),
      shift: held.contains(.shift), key: key)
  }
}
