import AppKit
import SwiftUI
import VisorKit

struct PanePicker: View {
  private static let tiled: CGFloat = 480
  private static let hinted: CGFloat = 500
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
  @State private var rexMachines = MacRexMachines()
  @State private var creatingRex: String?
  @State private var opened = false
  @FocusState private var typing: Bool

  var body: some View {
    Group {
      if focused { picker } else { PaneWaiting(reason: model.gone) }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .onChange(of: focused) { _, now in
      if !now { opened = false }
    }
    .onGeometryChange(for: CGSize.self) {
      $0.size
    } action: {
      size = $0
    }
  }

  private var term: String { String(query.drop { $0 == " " || $0 == "#" }) }

  private var small: Bool { size.width < Self.roomy.width || size.height < Self.roomy.height }

  private var covered: Bool {
    PaneMap.shared.open || app.paletteOpen || Keyboard.shared.guideOpen || app.compose != nil
      || PaneStore.shared.renamingTab != nil
  }

  private var picker: some View {
    let shown = Shown(
      sections: PanePickerSource(
        app: app, pane: model, query: term, search: search, detached: detached, machines: rexMachines.machines
      )
      .sections,
      tiled: term.isEmpty && size.width >= Self.tiled)
    let current = shown.entries.first { $0.id == selected } ?? shown.entries.first
    let waiting = small && query.isEmpty && !opened && !model.replacing

    return VStack(alignment: .leading, spacing: 0) {
      field(shown, current: current)
        .frame(height: waiting ? 1 : nil, alignment: .top)
        .clipped()
        .opacity(waiting ? 0 : 1)
        .accessibilityHidden(waiting)

      if waiting {
        PaneWaiting(reason: model.gone)
          .contentShape(.rect)
          .onTapGesture {
            opened = true
            typing = true
          }
      } else {
        if let gone = model.gone {
          Text(gone).font(.system(size: 12.5)).foregroundStyle(Palette.dim).lineLimit(1)
            .padding(.horizontal, 18).padding(.bottom, 8)
        }

        list(shown, current: current)

        if !small {
          PanePickerBar(origin: model.origin, replacing: model.replacing, wide: size.width >= Self.hinted) {
            if let current { open(current) }
          } cancel: {
            cancel()
          }
        }
      }
    }
    .onAppear {
      typing = !covered
      model.choosing = model.replacing || !query.isEmpty
    }
    .task {
      async let shells = PaneStore.shared.detachedShells()
      async let loadRex: Void = rexMachines.load(app)
      detached = await shells
      await loadRex
    }
    .task(id: term) { await search.run(term, app: app) }
    .onChange(of: query) {
      selected = ""
      model.choosing = model.replacing || !query.isEmpty
    }
    .onDisappear { model.choosing = false }
  }

  private func field(_ shown: Shown, current: PanePickerEntry?) -> some View {
    DeskSearchField(
      prompt: "What goes in this pane?", text: $query, width: nil, height: 44,
      registration: TextVimRegistration(
        kind: .picker, multiline: false, styled: true,
        onPickerMove: { move, count in pickerMove(move, count: count, shown: shown, from: current) },
        onPickerClose: { if query.isEmpty { cancel() } else { query = "" } })
    )
    .tint(Palette.accent)
    .focused($typing)
    .autocorrectionDisabled()
    .onKeyPress { press in pressed(press, shown, current: current) }
    .background { PickerFieldFocus(active: focused && !covered) { typing = true } }
    .accessibilityAddTraits(.isSearchField)
    .padding(.horizontal, 18 - ToolbarButtonStyle.itemGap)
    .padding(.top, 18)
    .padding(.bottom, 10)
  }

  private func pickerMove(_ move: PromptAction.Move, count: Int?, shown: Shown, from current: PanePickerEntry?) {
    let entries = shown.entries

    guard !entries.isEmpty else { return }

    let steps = count ?? 1

    switch move {
    case .down: _ = step(steps, shown, from: current)
    case .up: _ = step(-steps, shown, from: current)
    case .first: selected = entries[min(max(steps - 1, 0), entries.count - 1)].id
    case .last: selected = entries[count.map { min(max($0 - 1, 0), entries.count - 1) } ?? (entries.count - 1)].id
    }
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
            if section.title == PanePickerSource.rexTitle {
              PanePickerRexSection(
                groups: section.rex, query: term, results: PaletteResults(app: app, query: term, search: search),
                selected: current?.id, hovered: $hovered, creating: creatingRex,
                open: { open($0) },
                newSession: { createRexSession(on: $0) },
                newWindow: { createRexWindow(on: $0, in: $1) }
              )
              .padding(.top, section.id == shown.sections.first?.id ? 4 : 14)
            } else {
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
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
      .contentMargins(.bottom, Space.lg, for: .scrollContent)
      .scrollEdgeFades()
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
        .contextMenu {
          if let end = entry.end {
            Button("End Terminal", role: .destructive) { endShell(end) }
          }
        }
        .id(entry.id)
      }
    }
    .padding(.horizontal, 10)
    .padding(.vertical, 6)
  }

  private func endShell(_ end: @escaping () async -> Void) {
    Task {
      await end()
      detached = await PaneStore.shared.detachedShells()
    }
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
      swap(shown, from: current, backwards: press.modifiers.contains(.shift))
    case .delete where press.modifiers.contains(.command):
      guard let end = current?.end else { return .ignored }

      endShell(end)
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

  private func swap(_ shown: Shown, from current: PanePickerEntry?, backwards: Bool) {
    if shown.tiled {
      let onTiles = shown.tiles.contains { $0.id == current?.id }

      if let next = onTiles ? shown.rows.first : shown.tiles.first(where: \.offered) { selected = next.id }

      return
    }

    let groups = shown.sections.map { $0.entries.filter(\.offered) }.filter { !$0.isEmpty }

    guard groups.count > 1, let at = groups.firstIndex(where: { $0.contains { $0.id == current?.id } }) else { return }

    let next = (at + (backwards ? -1 : 1) + groups.count) % groups.count

    selected = groups[next][0].id
  }

  // MARK: Opening

  private func createRexSession(on machine: MacRexMachine) {
    let busyID = "session:\(machine.id)"

    guard creatingRex == nil else { return }

    creatingRex = busyID
    Task {
      defer { if creatingRex == busyID { creatingRex = nil } }

      do {
        guard let created = try await MacRexMachines.createSession(on: machine, app: app) else { return }

        openRexWindow(machine: machine.member?.url, session: created.session, window: created.window)
      } catch {
        app.failure = "Couldn't create a Rex session: \(error.localizedDescription)"
      }
    }
  }

  private func createRexWindow(on machine: MacRexMachine, in session: RexSessions.Session) {
    let busyID = "window:\(machine.id):\(session.id)"

    guard creatingRex == nil else { return }

    creatingRex = busyID
    Task {
      defer { if creatingRex == busyID { creatingRex = nil } }

      do {
        guard let window = try await MacRexMachines.createWindow(in: session, on: machine, app: app) else { return }

        openRexWindow(machine: machine.member?.url, session: session.id, window: window)
      } catch {
        app.failure = "Couldn't create a Rex window: \(error.localizedDescription)"
      }
    }
  }

  private func openRexWindow(machine: String?, session: String, window: String) {
    let store = PaneStore.shared

    store.focus(model.id, keys: false)
    model.show(RexWindowPaneModel(machine: machine, session: session, window: window))
    Task { store.focus(model.id) }
  }

  private func open(_ entry: PanePickerEntry, staying: Bool = false) {
    guard entry.offered else { return }

    let store = PaneStore.shared
    let origin = model.origin?.pane

    store.focus(model.id, keys: false)
    entry.open()
    model.replacing = false

    // oxlint-disable-next-line visor/comments -- the picker's field leaves the window with the keys
    // The field that had the keys is gone once the pane shows what was picked, so the pane takes them by name.
    Task { store.focus(staying ? origin ?? model.id : model.id) }
  }

  private func cancel() {
    if model.replacing {
      PaneStore.shared.keepContent(model.id)
    } else if model.origin != nil {
      PaneStore.shared.cancelSplit(model.id)
    } else if opened {
      opened = false
    }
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

// oxlint-disable-next-line visor/comments -- SwiftUI focus doesn't take first responder from AppKit views
/// SwiftUI's `@FocusState` leaves an AppKit first responder (a terminal, composer, web view or pane host) holding
/// the keys when a new picker mounts or regains focus, so this claims the picker's own text field directly.
struct PickerFieldFocus: NSViewRepresentable {
  let active: Bool
  let focus: () -> Void

  func makeNSView(context: Context) -> PickerFocusView { PickerFocusView(active: active, focus: focus) }

  func updateNSView(_ view: PickerFocusView, context: Context) { view.set(active: active, focus: focus) }
}

final class PickerFocusView: NSView {
  private var active: Bool
  private var focus: () -> Void

  init(active: Bool, focus: @escaping () -> Void) {
    self.active = active
    self.focus = focus
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window != nil, active { claim() }
  }

  func set(active next: Bool, focus: @escaping () -> Void) {
    self.focus = focus

    let became = next && !active

    active = next

    if became, window != nil { claim() }
  }

  private func claim() {
    apply()
    DispatchQueue.main.async { [weak self] in self?.apply() }
  }

  private func apply() {
    guard active, let window else { return }

    let field = ownField()

    if let field, Self.holds(field, in: window) { return }

    // oxlint-disable-next-line visor/comments -- AppKit logs a symbolicated backtrace for a first responder outside its window
    // A field not in the window yet gets nil, as AppKit would set after logging, and the second try takes the field.
    if let field, field.window === window {
      window.makeFirstResponder(field)
    } else {
      window.makeFirstResponder(nil)
    }

    focus()
  }

  private func ownField() -> NSTextField? {
    var root: NSView? = superview

    while let view = root {
      if let field = Self.editableField(in: view) { return field }

      if view is PaneContainerView { break }

      root = view.superview
    }

    return nil
  }

  private static func editableField(in view: NSView) -> NSTextField? {
    if let field = view as? NSTextField, field.isEditable { return field }

    for child in view.subviews {
      if let found = editableField(in: child) { return found }
    }

    return nil
  }

  private static func holds(_ field: NSTextField, in window: NSWindow) -> Bool {
    if window.firstResponder === field { return true }

    if let editor = window.firstResponder as? NSTextView, editor.isFieldEditor {
      return editor.delegate as AnyObject === field
    }

    return false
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
