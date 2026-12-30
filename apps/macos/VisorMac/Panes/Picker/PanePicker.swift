import AppKit
import SwiftUI
import VisorKit

struct PanePicker: View {
  let model: PaneModel
  let focused: Bool
  @Environment(AppModel.self) private var app
  @State private var state = PanePickerState()
  @State private var search = PaletteSearch()

  var body: some View {
    GeometryReader { space in
      Group {
        if focused {
          PanePickerChoices(
            model: model, sections: sections, room: PanePickerRoom(space.size), state: state, search: search)
        } else {
          PaneWaiting(reason: model.gone)
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
    .onChange(of: focused) { _, now in
      if !now { state.opened = false }
    }
  }

  private var sections: [PanePickerSection] {
    PanePickerSource(
      app: app, pane: model, query: state.term, search: search, detached: state.detached,
      machines: MacRexMachines.shared.machines
    )
    .sections
  }
}

@Observable
private final class PanePickerState {
  var query = ""
  var selected = ""
  var column = 0
  var opened = false
  var detached: [PaneShell] = []
  var creatingRex: String?

  var term: String { String(query.drop { $0 == " " || $0 == "#" }) }
}

private struct PanePickerRoom {
  let small: Bool
  let tiled: Bool
  let hinted: Bool

  init(_ size: CGSize) {
    small = size.width < 360 || size.height < 300
    tiled = size.width >= 480
    hinted = size.width >= 500
  }
}

private struct PanePickerChoices: View {
  let model: PaneModel
  let sections: [PanePickerSection]
  let room: PanePickerRoom
  @Bindable var state: PanePickerState
  let search: PaletteSearch
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var store
  @FocusState private var typing: Bool

  private var covered: Bool {
    PaneMap.shared.open || app.paletteOpen || keyboard.guideOpen || app.compose != nil
      || store.renamingTab != nil
  }

  var body: some View {
    let shown = Shown(sections: sections, tiled: state.term.isEmpty && room.tiled)
    let current = shown.entries.first { $0.id == state.selected } ?? shown.entries.first
    let waiting = room.small && state.query.isEmpty && !state.opened && !model.replacing

    VStack(alignment: .leading, spacing: 0) {
      field(shown, current: current)
        .frame(height: waiting ? 1 : nil, alignment: .top)
        .clipped()
        .opacity(waiting ? 0 : 1)
        .accessibilityHidden(waiting)

      if waiting {
        PaneWaiting(reason: model.gone)
          .contentShape(.rect)
          .onTapGesture {
            state.opened = true
            typing = true
          }
      } else {
        if let gone = model.gone {
          Text(gone).font(.desk(.caption)).foregroundStyle(Palette.dim).lineLimit(1)
            .padding(.horizontal, 18).padding(.bottom, 8)
        }

        list(shown, current: current)

        if !room.small {
          PanePickerBar(origin: model.origin, replacing: model.replacing, wide: room.hinted) {
            if let current { open(current) }
          } cancel: {
            cancel()
          }
        }
      }
    }
    .onAppear {
      typing = !covered
      model.choosing = model.replacing || !state.query.isEmpty
    }
    .task {
      async let shells = store.detachedShells()
      async let loadRex: Void = MacRexMachines.shared.load(app)
      state.detached = await shells
      await loadRex
    }
    .task(id: state.term) { await search.run(state.term, app: app) }
    .onChange(of: state.query) {
      state.selected = ""
      model.choosing = model.replacing || !state.query.isEmpty
    }
    .onDisappear { model.choosing = false }
  }

  private func field(_ shown: Shown, current: PanePickerEntry?) -> some View {
    DeskSearchField(
      prompt: "What goes in this pane?", text: $state.query, width: nil,
      registration: TextVimRegistration(
        kind: .picker, multiline: false, styled: true,
        onPickerMove: { move, count in pickerMove(move, count: count, shown: shown, from: current) },
        onPickerClose: { if state.query.isEmpty { cancel() } else { state.query = "" } })
    )
    .tint(Palette.accent)
    .focused($typing)
    .autocorrectionDisabled()
    .onKeyPress { press in pressed(press, shown, current: current) }
    .background { PickerFieldFocus(active: !covered) { typing = true } }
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
    case .first: state.selected = entries[min(max(steps - 1, 0), entries.count - 1)].id
    case .last: state.selected = entries[count.map { min(max($0 - 1, 0), entries.count - 1) } ?? (entries.count - 1)].id
    }
  }

  private func list(_ shown: Shown, current: PanePickerEntry?) -> some View {
    ScrollViewReader { scroller in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0) {
          if shown.sections.isEmpty {
            PaletteEmpty(query: state.term, search: search).padding(.horizontal, 18).padding(.top, 4)
          }

          ForEach(shown.sections) { section in
            if section.title == PanePickerSource.rexTitle {
              PanePickerRexSection(
                groups: section.rex, query: state.term,
                results: PaletteResults(app: app, query: state.term, search: search),
                selected: current?.id, creating: state.creatingRex,
                open: { open($0) },
                newSession: { createRexSession(on: $0) },
                newWindow: { createRexWindow(on: $0, in: $1) }
              )
              .padding(.top, section.id == shown.sections.first?.id ? 4 : 14)
            } else {
              PanePickerHeading(title: section.title).padding(.top, section.id == shown.sections.first?.id ? 4 : 14)

              if let note = section.note {
                Text(note).font(.desk(.caption)).foregroundStyle(Palette.dim).padding(.horizontal, 18)
                  .padding(.top, 8)
              }

              if shown.tiled, section.title == PanePickerSource.places {
                PanePlaceGrid(entries: section.entries, selected: current?.id) { open($0) }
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

  // oxlint-disable-next-line visor/comments -- a lazy stack builds all of a stack inside it at once
  /// Its rows go straight into the list's lazy stack, which would build every row of a stack around them.
  @ViewBuilder
  private func rows(_ entries: [PanePickerEntry], current: PanePickerEntry?) -> some View {
    let results = PaletteResults(app: app, query: state.term, search: search)

    Color.clear.frame(height: 6)

    ForEach(entries) { entry in
      PanePickerButton {
        open(entry)
      } label: { hovered in
        PanePickerRow(entry: entry, title: results.lit(entry.title), lit: hovered || entry.id == current?.id)
      }
      .disabled(!entry.offered)
      .contextMenu {
        if let end = entry.end {
          Button("End terminal", role: .destructive) { endShell(end) }
        }
      }
      .id(entry.id)
      .padding(.horizontal, 10)
    }

    Color.clear.frame(height: 6)
  }

  private func endShell(_ end: @escaping () async -> Void) {
    Task {
      await end()
      state.detached = await store.detachedShells()
    }
  }

  // MARK: Keys

  private func pressed(_ press: KeyPress, _ shown: Shown, current: PanePickerEntry?) -> KeyPress.Result {
    let keys = keyboard.preferences.keys

    switch press.key {
    case .escape:
      if state.query.isEmpty { cancel() } else { state.query = "" }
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

      guard state.query.isEmpty, press.modifiers.isEmpty,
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

    state.selected = entries[at + by].id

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
        state.selected = rows[to].id
      } else if to < 0, let tile = lowest(tiles) {
        state.selected = tile.id
      }

      return .handled
    }

    let stride = (side.axis == .row ? 1 : columns) * (side == .left || side == .up ? -1 : 1)
    let to = at + stride

    if tiles.indices.contains(to) {
      state.selected = tiles[to].id
      state.column = to % columns
    } else if side == .down, let first = shown.rows.first {
      state.selected = first.id
    }

    return .handled
  }

  private func lowest(_ tiles: [PanePickerEntry]) -> PanePickerEntry? {
    let columns = PanePlaceGrid.columns
    let start = (max(tiles.count, 1) - 1) / columns * columns

    return tiles.indices.contains(start + state.column) ? tiles[start + state.column] : tiles.last
  }

  private func swap(_ shown: Shown, from current: PanePickerEntry?, backwards: Bool) {
    if shown.tiled {
      let onTiles = shown.tiles.contains { $0.id == current?.id }

      if let next = onTiles ? shown.rows.first : shown.tiles.first { state.selected = next.id }

      return
    }

    let groups = shown.sections.map { $0.entries.filter(\.offered) }.filter { !$0.isEmpty }

    guard groups.count > 1, let at = groups.firstIndex(where: { $0.contains { $0.id == current?.id } }) else { return }

    let next = (at + (backwards ? -1 : 1) + groups.count) % groups.count

    state.selected = groups[next][0].id
  }

  // MARK: Opening

  private func createRexSession(on machine: MacRexMachine) {
    let busyID = "session:\(machine.id)"

    guard state.creatingRex == nil else { return }

    state.creatingRex = busyID
    Task {
      defer { if state.creatingRex == busyID { state.creatingRex = nil } }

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

    guard state.creatingRex == nil else { return }

    state.creatingRex = busyID
    Task {
      defer { if state.creatingRex == busyID { state.creatingRex = nil } }

      do {
        guard let window = try await MacRexMachines.createWindow(in: session, on: machine, app: app) else { return }

        openRexWindow(machine: machine.member?.url, session: session.id, window: window)
      } catch {
        app.failure = "Couldn't create a Rex window: \(error.localizedDescription)"
      }
    }
  }

  private func openRexWindow(machine: String?, session: String, window: String) {
    store.focus(model.id, keys: false)
    store.take(model) { model.show(.rex(RexWindowPaneModel(machine: machine, session: session, window: window))) }
  }

  private func open(_ entry: PanePickerEntry, staying: Bool = false) {
    guard entry.offered, !model.arriving else { return }

    let origin = model.origin?.pane

    store.focus(model.id, keys: false)
    store.take(model, entry.open)

    if model.arriving, !staying { return }

    model.replacing = false

    // oxlint-disable-next-line visor/comments -- the picker's field leaves the window with the keys
    // The field that had the keys is gone once the pane shows what was picked, so the pane takes them by name.
    Task { store.focus(staying ? origin ?? model.id : model.id) }
  }

  private func cancel() {
    if model.arriving {
      store.arrive(model.id)
    } else if model.replacing {
      store.keepContent(model.id)
    } else if model.origin != nil {
      store.cancelSplit(model.id)
    } else if state.opened {
      state.opened = false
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

final class PickerFocusView: ClickThroughView {
  private var active: Bool
  private var focus: () -> Void

  init(active: Bool, focus: @escaping () -> Void) {
    self.active = active
    self.focus = focus
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window != nil, active { claim() }
  }

  func set(active next: Bool, focus: @escaping () -> Void) {
    self.focus = focus

    let became = next && !active

    active = next

    guard became, window != nil else { return }

    claim()
    // oxlint-disable-next-line visor/comments -- AppKit selects a text field's whole text when it takes focus
    // AppKit selects all of the search as it takes focus back, which the next key would replace. A click that
    // brought the focus here has already put the cursor where it belongs.
    if let editor = ownField()?.currentEditor(), editor.selectedRange.length == editor.string.utf16.count {
      editor.moveToEndOfDocument(nil)
    }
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
