import Foundation
import GhosttyVt

public struct TerminalColor: Hashable, Sendable {
  public var red: UInt8
  public var green: UInt8
  public var blue: UInt8

  public init(red: UInt8, green: UInt8, blue: UInt8) {
    self.red = red
    self.green = green
    self.blue = blue
  }

  init(_ rgb: GhosttyColorRgb) { self.init(red: rgb.r, green: rgb.g, blue: rgb.b) }

  var rgb: GhosttyColorRgb { GhosttyColorRgb(r: red, g: green, b: blue) }
}

public struct TerminalPalette: Hashable, Sendable {
  public var foreground: TerminalColor
  public var background: TerminalColor
  public var cursor: TerminalColor
  public var ansi: [TerminalColor]

  public init(foreground: TerminalColor, background: TerminalColor, cursor: TerminalColor, ansi: [TerminalColor]) {
    self.foreground = foreground
    self.background = background
    self.cursor = cursor
    self.ansi = ansi
  }
}

public struct TerminalCell: Hashable, Sendable {
  public var text: String
  public var foreground: TerminalColor?
  public var background: TerminalColor?
  public var bold = false
  public var italic = false
  public var faint = false
  public var underline = false
  public var strikethrough = false
  public var inverse = false
  public var invisible = false
  public var selected = false
}

public struct TerminalCursor: Hashable, Sendable {
  public enum Shape: Sendable { case block, bar, underline, hollow }

  public var column: Int
  public var row: Int
  public var shape: Shape
}

public struct TerminalFrame: Sendable {
  public var columns: Int
  public var rows: [[TerminalCell]]
  public var rowOffset: Int
  public var totalRows: Int
  public var foreground: TerminalColor
  public var background: TerminalColor
  public var cursorColor: TerminalColor?
  public var cursor: TerminalCursor?

  public var lastUsedRow: Int {
    let drawn = rows.lastIndex { row in
      row.contains { $0.background != nil || $0.inverse || (!$0.invisible && !$0.text.allSatisfy(\.isWhitespace)) }
    }

    return max(drawn.map { $0 + rowOffset } ?? 0, cursor?.row ?? 0)
  }
}

public enum TerminalKey: Hashable, Sendable {
  case escape, tab, enter, backspace, delete
  case up, down, left, right
  case home, end, pageUp, pageDown
  case character(Character)
}

public struct TerminalModifiers: OptionSet, Hashable, Sendable {
  public let rawValue: UInt16

  public init(rawValue: UInt16) { self.rawValue = rawValue }

  public static let shift = TerminalModifiers(rawValue: UInt16(GHOSTTY_MODS_SHIFT))
  public static let control = TerminalModifiers(rawValue: UInt16(GHOSTTY_MODS_CTRL))
  public static let alt = TerminalModifiers(rawValue: UInt16(GHOSTTY_MODS_ALT))
}

public struct TerminalError: Error, Hashable, Sendable {
  public let operation: String
  /// libghostty's result, or nil when it said it worked but gave nothing back.
  public let code: Int32?
}

/// libghostty-vt isn't thread-safe, so `Terminal` lives on the main actor.
@MainActor
public final class Terminal {
  let handle: GhosttyTerminal
  private let renderState: GhosttyRenderState
  private var rowIterator: GhosttyRenderStateRowIterator?
  private var rowCells: GhosttyRenderStateRowCells?
  private var lastCursor: TerminalCursor?
  private let encoder: GhosttyKeyEncoder
  private let keyEvent: GhosttyKeyEvent

  /// What the terminal answers a program's queries with, like its cursor position. Send it to the
  /// program, unless something else already answers, as Rex's own terminal does.
  public var reply: (([UInt8]) -> Void)?
  public var titleChanged: ((String) -> Void)?
  private var cellSize = (width: 8, height: 16)

  public convenience init(columns: Int, rows: Int) throws {
    var handle: GhosttyTerminal?

    try Self.check(
      "terminal_new", ghostty_terminal_new(nil, &handle, UInt16(clamping: columns), UInt16(clamping: rows)))

    guard let handle else { throw TerminalError(operation: "terminal_new", code: nil) }

    try self.init(handle: handle)
  }

  public static func restore(snapshot bytes: [UInt8]) throws -> (terminal: Terminal, length: Int) {
    var decoder: GhosttySnapshotDecoder?
    var handle: GhosttyTerminal?
    var length = 0

    try bytes.withUnsafeBufferPointer { buffer in
      try check(
        "snapshot_decoder_new", ghostty_snapshot_decoder_new_buf(nil, &decoder, buffer.baseAddress, buffer.count))
      defer { ghostty_snapshot_decoder_free(decoder) }

      try check("snapshot_decoder_decode", ghostty_snapshot_decoder_decode(decoder, &handle))
      try check(
        "snapshot_decoder_get",
        ghostty_snapshot_decoder_get(decoder, GHOSTTY_SNAPSHOT_DECODER_DATA_SOURCE_OFFSET, &length))
    }

    guard let handle else { throw TerminalError(operation: "snapshot_decoder_decode", code: nil) }

    return (try Terminal(handle: handle), length)
  }

  private init(handle: GhosttyTerminal) throws {
    var state: GhosttyRenderState?
    var encoder: GhosttyKeyEncoder?
    var event: GhosttyKeyEvent?

    try Self.check("render_state_new", ghostty_render_state_new(nil, &state))
    try Self.check("row_iterator_new", ghostty_render_state_row_iterator_new(nil, &rowIterator))
    try Self.check("row_cells_new", ghostty_render_state_row_cells_new(nil, &rowCells))
    try Self.check("key_encoder_new", ghostty_key_encoder_new(nil, &encoder))
    try Self.check("key_event_new", ghostty_key_event_new(nil, &event))

    guard let state, let encoder, let event else { throw TerminalError(operation: "init", code: nil) }

    self.handle = handle
    renderState = state
    self.encoder = encoder
    keyEvent = event

    let me = Unmanaged.passUnretained(self).toOpaque()
    let writePty: GhosttyTerminalWritePtyFn = { _, userdata, data, length in
      guard let userdata, let data else { return }

      let bytes = Array(UnsafeBufferPointer(start: data, count: length))

      // libghostty calls back during write, on the caller's thread.
      MainActor.assumeIsolated { Unmanaged<Terminal>.fromOpaque(userdata).takeUnretainedValue().reply?(bytes) }
    }
    let titleChanged: GhosttyTerminalTitleChangedFn = { _, userdata in
      guard let userdata else { return }

      MainActor.assumeIsolated {
        let terminal = Unmanaged<Terminal>.fromOpaque(userdata).takeUnretainedValue()

        terminal.titleChanged?(terminal.title)
      }
    }

    ghostty_terminal_set(handle, GHOSTTY_TERMINAL_OPT_USERDATA, me)
    ghostty_terminal_set(handle, GHOSTTY_TERMINAL_OPT_WRITE_PTY, unsafeBitCast(writePty, to: UnsafeRawPointer.self))
    ghostty_terminal_set(
      handle, GHOSTTY_TERMINAL_OPT_TITLE_CHANGED, unsafeBitCast(titleChanged, to: UnsafeRawPointer.self))
  }

  isolated deinit {
    ghostty_key_event_free(keyEvent)
    ghostty_key_encoder_free(encoder)
    ghostty_render_state_row_cells_free(rowCells)
    ghostty_render_state_row_iterator_free(rowIterator)
    ghostty_render_state_free(renderState)
    ghostty_terminal_free(handle)
  }

  static func check(_ operation: String, _ result: GhosttyResult) throws {
    guard result == GHOSTTY_SUCCESS else { throw TerminalError(operation: operation, code: result.rawValue) }
  }

  public func write(_ bytes: some Collection<UInt8>) {
    let written: Void? = bytes.withContiguousStorageIfAvailable { buffer in
      ghostty_terminal_vt_write(handle, buffer.baseAddress, buffer.count)
    }

    if written == nil {
      let copy = Array(bytes)

      copy.withUnsafeBufferPointer { ghostty_terminal_vt_write(handle, $0.baseAddress, $0.count) }
    }
  }

  public func write(_ text: String) { write(Array(text.utf8)) }

  public func reset() { ghostty_terminal_reset(handle) }

  public func resize(columns: Int, rows: Int, cellWidth: Int? = nil, cellHeight: Int? = nil) {
    cellSize = (cellWidth ?? cellSize.width, cellHeight ?? cellSize.height)
    ghostty_terminal_resize(
      handle, UInt16(clamping: max(columns, 1)), UInt16(clamping: max(rows, 1)), UInt32(clamping: cellSize.width),
      UInt32(clamping: cellSize.height))
  }

  public var title: String {
    var string = GhosttyString()

    guard ghostty_terminal_get(handle, GHOSTTY_TERMINAL_DATA_TITLE, &string) == GHOSTTY_SUCCESS,
      let pointer = string.ptr
    else { return "" }

    return String(decoding: UnsafeBufferPointer(start: pointer, count: string.len), as: UTF8.self)
  }

  func value<T>(_ data: GhosttyTerminalData, as type: T.Type) -> T? {
    let pointer = UnsafeMutablePointer<T>.allocate(capacity: 1)

    defer { pointer.deallocate() }

    return ghostty_terminal_get(handle, data, pointer) == GHOSTTY_SUCCESS ? pointer.pointee : nil
  }

  public func setPalette(_ palette: TerminalPalette) {
    var foreground = palette.foreground.rgb
    var background = palette.background.rgb
    var cursor = palette.cursor.rgb
    var colors = [GhosttyColorRgb](repeating: GhosttyColorRgb(), count: 256)

    colors.withUnsafeMutableBytes {
      _ = ghostty_terminal_get(handle, GHOSTTY_TERMINAL_DATA_COLOR_PALETTE_DEFAULT, $0.baseAddress)
    }

    for (index, color) in palette.ansi.prefix(16).enumerated() { colors[index] = color.rgb }

    ghostty_terminal_set(handle, GHOSTTY_TERMINAL_OPT_COLOR_FOREGROUND, &foreground)
    ghostty_terminal_set(handle, GHOSTTY_TERMINAL_OPT_COLOR_BACKGROUND, &background)
    ghostty_terminal_set(handle, GHOSTTY_TERMINAL_OPT_COLOR_CURSOR, &cursor)
    colors.withUnsafeBytes { _ = ghostty_terminal_set(handle, GHOSTTY_TERMINAL_OPT_COLOR_PALETTE, $0.baseAddress) }
  }

  public func scroll(by rows: Int) {
    var behavior = GhosttyTerminalScrollViewport()

    behavior.tag = GHOSTTY_TERMINAL_SCROLL_VIEWPORT_DELTA
    behavior.value.delta = rows
    ghostty_terminal_scroll_viewport(handle, behavior)
  }

  public func scrollToBottom() {
    var behavior = GhosttyTerminalScrollViewport()

    behavior.tag = GHOSTTY_TERMINAL_SCROLL_VIEWPORT_BOTTOM
    ghostty_terminal_scroll_viewport(handle, behavior)
  }

  public var holdsScreen: Bool { mode(2026) }

  public var tracksMouse: Bool { value(GHOSTTY_TERMINAL_DATA_MOUSE_TRACKING, as: Bool.self) == true }

  /// What scrolling `rows` sends a program that scrolls itself, as a desktop terminal does: a wheel
  /// turn a row when it tracks the mouse, or an arrow key a row on the alternate screen, which has
  /// no scrollback. Empty when the terminal scrolls its own scrollback. Negative rows go back.
  public func wheel(rows: Int, column: Int, row: Int) -> [UInt8] {
    guard rows != 0 else { return [] }

    let turn: [UInt8]

    if tracksMouse {
      turn = mouse(
        GHOSTTY_MOUSE_ACTION_PRESS, rows < 0 ? GHOSTTY_MOUSE_BUTTON_FOUR : GHOSTTY_MOUSE_BUTTON_FIVE, column: column,
        row: row)
    } else if value(GHOSTTY_TERMINAL_DATA_ACTIVE_SCREEN, as: GhosttyTerminalScreen.self)
      == GHOSTTY_TERMINAL_SCREEN_ALTERNATE, mode(1007)
    {
      turn = encode(rows < 0 ? .up : .down)
    } else {
      return []
    }

    return Array(repeatElement(turn, count: abs(rows)).joined())
  }

  public func click(column: Int, row: Int) -> [UInt8] {
    guard tracksMouse else { return [] }

    return [GHOSTTY_MOUSE_ACTION_PRESS, GHOSTTY_MOUSE_ACTION_RELEASE].flatMap {
      mouse($0, GHOSTTY_MOUSE_BUTTON_LEFT, column: column, row: row)
    }
  }

  private func mode(_ number: UInt16) -> Bool {
    var mode = GhosttyTerminalModeConfig(mode: ghostty_mode_new(number, false), value: false)

    return ghostty_terminal_get(handle, GHOSTTY_TERMINAL_DATA_MODE, &mode) == GHOSTTY_SUCCESS && mode.value
  }

  private func mouse(_ action: GhosttyMouseAction, _ button: GhosttyMouseButton, column: Int, row: Int) -> [UInt8] {
    var mouse: GhosttyMouseEncoder?
    var event: GhosttyMouseEvent?

    guard ghostty_mouse_encoder_new(nil, &mouse) == GHOSTTY_SUCCESS, let mouse else { return [] }

    defer { ghostty_mouse_encoder_free(mouse) }

    guard ghostty_mouse_event_new(nil, &event) == GHOSTTY_SUCCESS, let event else { return [] }

    defer { ghostty_mouse_event_free(event) }

    ghostty_mouse_encoder_set_from_terminal(mouse, handle)

    // A pixel a cell, so a position is its cell.
    var size = GhosttyMouseEncoderSize()

    size.size = MemoryLayout<GhosttyMouseEncoderSize>.size
    size.screen_width = UInt32(value(GHOSTTY_TERMINAL_DATA_COLS, as: UInt16.self) ?? 1)
    size.screen_height = UInt32(value(GHOSTTY_TERMINAL_DATA_ROWS, as: UInt16.self) ?? 1)
    size.cell_width = 1
    size.cell_height = 1
    ghostty_mouse_encoder_set(mouse, GHOSTTY_MOUSE_ENCODER_OPT_SIZE, &size)

    ghostty_mouse_event_set_action(event, action)
    ghostty_mouse_event_set_button(event, button)
    ghostty_mouse_event_set_position(event, GhosttyMousePosition(x: Float(column) + 0.5, y: Float(row) + 0.5))

    var buffer = [UInt8](repeating: 0, count: 64)
    var written = 0

    guard ghostty_mouse_encoder_encode(mouse, event, &buffer, buffer.count, &written) == GHOSTTY_SUCCESS else {
      return []
    }

    return Array(buffer.prefix(written))
  }

  public var hasRowsAbove: Bool {
    (value(GHOSTTY_TERMINAL_DATA_SCROLLBAR, as: GhosttyTerminalScrollbar.self)?.offset ?? 0) > 0
  }

  public var atBottom: Bool { value(GHOSTTY_TERMINAL_DATA_VIEWPORT_ACTIVE, as: Bool.self) ?? true }

  public func encode(_ key: TerminalKey, modifiers: TerminalModifiers = []) -> [UInt8] {
    var altPrefix = true

    ghostty_key_encoder_set_from_terminal(encoder, handle)
    // A phone has no Meta key, so Alt sends ESC first, as readline and most shells expect.
    ghostty_key_encoder_set(encoder, GHOSTTY_KEY_ENCODER_OPT_ALT_ESC_PREFIX, &altPrefix)
    // Alt is the row's modifier, never the Mac's Option composing a character.
    var optionAsAlt = GHOSTTY_OPTION_AS_ALT_TRUE

    ghostty_key_encoder_set(encoder, GHOSTTY_KEY_ENCODER_OPT_MACOS_OPTION_AS_ALT, &optionAsAlt)
    ghostty_key_event_set_action(keyEvent, GHOSTTY_KEY_ACTION_PRESS)
    ghostty_key_event_set_mods(keyEvent, GhosttyMods(modifiers.rawValue))

    let (code, text, unshifted) = Self.describe(key)

    ghostty_key_event_set_key(keyEvent, code)
    ghostty_key_event_set_unshifted_codepoint(keyEvent, unshifted)

    let utf8 = Array(text.utf8)
    var buffer = [UInt8](repeating: 0, count: 32)
    var written = 0

    utf8.withUnsafeBufferPointer { bytes in
      ghostty_key_event_set_utf8(keyEvent, GhosttyString(ptr: bytes.baseAddress, len: bytes.count))

      if ghostty_key_encoder_encode(encoder, keyEvent, &buffer, buffer.count, &written) == GHOSTTY_OUT_OF_SPACE {
        buffer = [UInt8](repeating: 0, count: written)
        written = 0
        _ = ghostty_key_encoder_encode(encoder, keyEvent, &buffer, buffer.count, &written)
      }

      // The event keeps no copy of the text.
      ghostty_key_event_set_utf8(keyEvent, GhosttyString(ptr: nil, len: 0))
    }

    return Array(buffer.prefix(written))
  }

  private static func describe(_ key: TerminalKey) -> (GhosttyKey, String, UInt32) {
    switch key {
    case .escape: (GHOSTTY_KEY_ESCAPE, "", 0)
    case .tab: (GHOSTTY_KEY_TAB, "", 0)
    case .enter: (GHOSTTY_KEY_ENTER, "", 0)
    case .backspace: (GHOSTTY_KEY_BACKSPACE, "", 0)
    case .delete: (GHOSTTY_KEY_DELETE, "", 0)
    case .up: (GHOSTTY_KEY_ARROW_UP, "", 0)
    case .down: (GHOSTTY_KEY_ARROW_DOWN, "", 0)
    case .left: (GHOSTTY_KEY_ARROW_LEFT, "", 0)
    case .right: (GHOSTTY_KEY_ARROW_RIGHT, "", 0)
    case .home: (GHOSTTY_KEY_HOME, "", 0)
    case .end: (GHOSTTY_KEY_END, "", 0)
    case .pageUp: (GHOSTTY_KEY_PAGE_UP, "", 0)
    case .pageDown: (GHOSTTY_KEY_PAGE_DOWN, "", 0)
    case .character(let character):
      character == " " ? (GHOSTTY_KEY_SPACE, " ", 0x20) : physical(character)
    }
  }

  // Letters and digits have physical keys, which Ctrl and Alt need; anything else is its text.
  private static func physical(_ character: Character) -> (GhosttyKey, String, UInt32) {
    let lower = Character(character.lowercased())
    let scalar = lower.unicodeScalars.first?.value ?? 0

    if lower.isASCII, ("a"..."z").contains(lower) {
      return (GhosttyKey(rawValue: GHOSTTY_KEY_A.rawValue + scalar - 0x61), String(character), scalar)
    }

    if lower.isASCII, ("0"..."9").contains(lower) {
      return (GhosttyKey(rawValue: GHOSTTY_KEY_DIGIT_0.rawValue + scalar - 0x30), String(character), scalar)
    }

    return (GHOSTTY_KEY_UNIDENTIFIED, String(character), scalar)
  }

  /// A line break that doesn't submit: Shift+Enter when the program asked for the Kitty keyboard
  /// protocol (such as agent TUIs), otherwise Alt+Enter (ESC CR), which zsh and legacy TUIs take as
  /// a literal newline instead of printing `~`.
  public func newline() -> [UInt8] {
    let kitty = value(GHOSTTY_TERMINAL_DATA_KITTY_KEYBOARD_FLAGS, as: GhosttyKittyKeyFlags.self) ?? 0

    return encode(.enter, modifiers: kitty != 0 ? .shift : .alt)
  }

  public func paste(_ text: String) -> [UInt8] {
    let bracketed = mode(2004)
    var data = Array(text.utf8CString.dropLast())
    var needed = 0

    _ = ghostty_paste_encode(&data, data.count, bracketed, nil, 0, &needed)

    var buffer = [UInt8](repeating: 0, count: needed)
    var written = 0

    _ = ghostty_paste_encode(&data, data.count, bracketed, &buffer, buffer.count, &written)

    return Array(buffer.prefix(written))
  }

  public func select(from start: (column: Int, row: Int), to end: (column: Int, row: Int)) {
    var selection = GhosttySelection()

    guard
      let first = gridRef(column: start.column, row: start.row),
      let last = gridRef(column: end.column, row: end.row)
    else { return }

    selection.start = first
    selection.end = last
    ghostty_terminal_set(handle, GHOSTTY_TERMINAL_OPT_SELECTION, &selection)
  }

  public func clearSelection() { ghostty_terminal_set(handle, GHOSTTY_TERMINAL_OPT_SELECTION, nil) }

  func gridRef(
    column: Int, row: Int, in space: GhosttyPointTag = GHOSTTY_POINT_TAG_VIEWPORT
  ) -> GhosttyGridRef? {
    var point = GhosttyPoint()
    var ref = GhosttyGridRef()

    point.tag = space
    point.value.coordinate.x = UInt16(clamping: max(column, 0))
    point.value.coordinate.y = UInt32(clamping: max(row, 0))

    return ghostty_terminal_grid_ref(handle, point, &ref) == GHOSTTY_SUCCESS ? ref : nil
  }

  public var gridSize: (columns: Int, rows: Int) {
    (
      columns: Int(value(GHOSTTY_TERMINAL_DATA_COLS, as: UInt16.self) ?? 0),
      rows: Int(value(GHOSTTY_TERMINAL_DATA_ROWS, as: UInt16.self) ?? 0)
    )
  }

  public func changedRows() -> IndexSet {
    ghostty_render_state_update(renderState, handle)
    ghostty_render_state_get(renderState, GHOSTTY_RENDER_STATE_DATA_ROW_ITERATOR, &rowIterator)

    var rows = IndexSet()
    var row: UInt16 = 0

    while ghostty_render_state_row_iterator_next_dirty(rowIterator, &row) { rows.insert(Int(row)) }

    ghostty_render_state_clean(renderState)

    let cursor = cursor()

    if cursor != lastCursor {
      for moved in [lastCursor, cursor] { if let moved { rows.insert(moved.row) } }

      lastCursor = cursor
    }

    return rows
  }

  public func frame(rows visibleRows: Range<Int>? = nil) -> TerminalFrame {
    ghostty_render_state_update(renderState, handle)

    var colors = GhosttyRenderStateColors()

    colors.size = MemoryLayout<GhosttyRenderStateColors>.size
    ghostty_render_state_get(renderState, GHOSTTY_RENDER_STATE_DATA_COLORS, &colors)

    let size = gridSize
    let slice = visibleRows.map { max($0.lowerBound, 0)..<max($0.upperBound, max($0.lowerBound, 0)) }
    var rows: [[TerminalCell]] = []

    rows.reserveCapacity(slice.map { min($0.count, size.rows) } ?? size.rows)
    ghostty_render_state_get(renderState, GHOSTTY_RENDER_STATE_DATA_ROW_ITERATOR, &rowIterator)

    var rowIndex = 0

    withUnsafeTemporaryAllocation(of: UInt32.self, capacity: 16) { scalars in
      while ghostty_render_state_row_iterator_next(rowIterator) {
        if let slice {
          if rowIndex >= slice.upperBound { break }
          if rowIndex < slice.lowerBound {
            rowIndex += 1
            continue
          }
        }

        ghostty_render_state_row_get(rowIterator, GHOSTTY_RENDER_STATE_ROW_DATA_CELLS, &rowCells)

        var row: [TerminalCell] = []

        row.reserveCapacity(size.columns)

        while ghostty_render_state_row_cells_next(rowCells) { row.append(cell(using: scalars)) }

        rows.append(row)
        rowIndex += 1
      }
    }

    return TerminalFrame(
      columns: rows.first?.count ?? size.columns,
      rows: rows,
      rowOffset: slice?.lowerBound ?? 0,
      totalRows: max(size.rows, rowIndex),
      foreground: TerminalColor(colors.foreground),
      background: TerminalColor(colors.background),
      cursorColor: colors.cursor_has_value ? TerminalColor(colors.cursor) : nil,
      cursor: cursor()
    )
  }

  private func cursor() -> TerminalCursor? {
    var state = GhosttyRenderStateCursor()

    state.size = MemoryLayout<GhosttyRenderStateCursor>.size
    ghostty_render_state_get(renderState, GHOSTTY_RENDER_STATE_DATA_CURSOR, &state)

    guard state.visible, state.viewport_has_value else { return nil }

    return TerminalCursor(
      column: Int(state.viewport_x), row: Int(state.viewport_y), shape: Self.shape(state.visual_style))
  }

  private static func shape(_ style: GhosttyCursorStyle) -> TerminalCursor.Shape {
    switch style {
    case GHOSTTY_CURSOR_STYLE_BAR: .bar
    case GHOSTTY_CURSOR_STYLE_UNDERLINE: .underline
    case GHOSTTY_CURSOR_STYLE_BLOCK_HOLLOW: .hollow
    default: .block
    }
  }

  private func cell(using scalars: UnsafeMutableBufferPointer<UInt32>) -> TerminalCell {
    var length: UInt32 = 0
    var cell = TerminalCell(text: "")

    ghostty_render_state_row_cells_get(rowCells, GHOSTTY_RENDER_STATE_ROW_CELLS_DATA_GRAPHEMES_LEN, &length)

    if length > 0 {
      var graphemes = GhosttyCodepointBuffer(ptr: scalars.baseAddress, cap: scalars.count, len: 0)

      ghostty_render_state_row_cells_get(rowCells, GHOSTTY_RENDER_STATE_ROW_CELLS_DATA_GRAPHEMES_BUF, &graphemes)

      let count = min(graphemes.len, scalars.count)

      if count == 1, let scalar = Unicode.Scalar(scalars[0]) {
        cell.text = String(scalar)
      } else if count > 0 {
        var view = String.UnicodeScalarView()

        view.reserveCapacity(count)

        for index in 0..<count {
          if let scalar = Unicode.Scalar(scalars[index]) { view.append(scalar) }
        }

        cell.text = String(view)
      }
    }

    var style = GhosttyStyle()
    var color = GhosttyColorRgb()
    var selected = false

    ghostty_render_state_row_cells_get(rowCells, GHOSTTY_RENDER_STATE_ROW_CELLS_DATA_STYLE, &style)

    if ghostty_render_state_row_cells_get(rowCells, GHOSTTY_RENDER_STATE_ROW_CELLS_DATA_FG_COLOR, &color)
      == GHOSTTY_SUCCESS
    {
      cell.foreground = TerminalColor(color)
    }

    if ghostty_render_state_row_cells_get(rowCells, GHOSTTY_RENDER_STATE_ROW_CELLS_DATA_BG_COLOR, &color)
      == GHOSTTY_SUCCESS
    {
      cell.background = TerminalColor(color)
    }

    ghostty_render_state_row_cells_get(rowCells, GHOSTTY_RENDER_STATE_ROW_CELLS_DATA_SELECTED, &selected)

    // GhosttyStyleFlags' bits, which style.h defines as macros Swift can't import.
    let flags = UInt16(style.flags)
    let has = { (bit: UInt16) in flags & (1 << bit) != 0 }

    cell.bold = has(0)
    cell.italic = has(1)
    cell.faint = has(2)
    cell.inverse = has(4)
    cell.invisible = has(5)
    cell.strikethrough = has(6)
    cell.underline = (flags >> 8) & 0x7 != 0
    cell.selected = selected

    return cell
  }
}

extension Terminal {
  public func selectedText() -> String? {
    var selection = GhosttySelection()

    guard ghostty_terminal_get(handle, GHOSTTY_TERMINAL_DATA_SELECTION, &selection) == GHOSTTY_SUCCESS else {
      return nil
    }

    return format { formatter in ghostty_formatter_set(formatter, GHOSTTY_FORMATTER_OPT_SELECTION, &selection) }
  }

  func text() -> String { format { _ in } ?? "" }

  private func format(_ configure: (GhosttyFormatter?) -> Void) -> String? {
    var formatter: GhosttyFormatter?

    guard ghostty_formatter_terminal_new(nil, &formatter, handle) == GHOSTTY_SUCCESS else { return nil }

    defer { ghostty_formatter_free(formatter) }

    var emit = GHOSTTY_FORMATTER_FORMAT_PLAIN
    var trim = true
    var pointer: UnsafeMutablePointer<UInt8>?
    var length = 0

    ghostty_formatter_set(formatter, GHOSTTY_FORMATTER_OPT_EMIT, &emit)
    ghostty_formatter_set(formatter, GHOSTTY_FORMATTER_OPT_TRIM, &trim)
    configure(formatter)

    guard ghostty_formatter_format_alloc(formatter, nil, &pointer, &length) == GHOSTTY_SUCCESS, let pointer else {
      return nil
    }

    defer { ghostty_free(nil, pointer, length) }

    return String(decoding: UnsafeBufferPointer(start: pointer, count: length), as: UTF8.self)
  }
}
