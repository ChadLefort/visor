import AppKit
import TerminalCore
import VisorKit

extension NSEvent {
  // oxlint-disable-next-line visor/comments -- Ghostty's Mac app scrolls at these speeds
  /// Twice as far as the fingers move, or three rows for each tick of a mouse wheel.
  fileprivate func scrolled(rowHeight: CGFloat) -> CGFloat {
    guard !hasPreciseScrollingDeltas else { return scrollingDeltaY * 2 }
    guard scrollingDeltaY != 0 else { return 0 }

    return copysign(max(abs(scrollingDeltaY), 1), scrollingDeltaY) * 3 * rowHeight
  }
}

final class TerminalCanvas: NSView, @preconcurrency NSTextInputClient, NSMenuItemValidation {
  var terminal: Terminal? {
    didSet {
      anchor = nil
      selection = nil
      resized(force: true)
    }
  }
  var send: ([UInt8]) -> Void = { _ in }
  var sendTurns: ([UInt8]) -> Void = { _ in }
  var paste: (String) -> Void = { _ in }
  var onResize: (_ columns: Int, _ rows: Int) -> Void = { _, _ in }
  var onFontSize: (CGFloat) -> Void = { _ in }
  var onFocus: (() -> Void)?
  var onNavigate: ((PaneSide) -> Bool)?
  var selectionColor: TerminalColor? { didSet { if selectionColor != oldValue { needsDisplay = true } } }
  var fontSize = CGFloat(TerminalSettings.defaultFontSize) { didSet { if fontSize != oldValue { fontChanged() } } }
  var fixedGrid = false
  private var drawnSize = (columns: 0, rows: 0)
  var acceptsInput = true
  // oxlint-disable-next-line visor/comments -- AppKit gives keys to one view per window, and only once it is in one
  /// The terminal is the one the owner types into. It takes the keys when that becomes so, and when it first
  /// reaches its window, rather than on every update, which would pull them back from a palette or a field.
  var wantsKeys = false {
    didSet { if wantsKeys, !oldValue { focus() } }
  }

  var covered = false {
    didSet {
      guard covered != oldValue else { return }

      if !covered {
        needsDisplay = true
      } else if window?.firstResponder === self {
        window?.makeFirstResponder(nil)
      }
    }
  }

  private var fonts = TerminalFonts(size: CGFloat(TerminalSettings.defaultFontSize))
  private var grid = (columns: 0, rows: 0)
  private var offsetX: CGFloat = 0
  private var offsetY: CGFloat = 0
  private var scrollRemainder: CGFloat = 0
  private var pinchSize: CGFloat?
  private var anchor: GridPoint?
  // oxlint-disable-next-line visor/comments -- AppKit focuses a clicked view, and its window, before the view hears of it
  /// A click that gives the terminal focus is older than the focus, which tells it from a click for the program.
  private var focusedSince: TimeInterval = 0
  private var pressedAt: TimeInterval = 0
  private var selection: (start: GridPoint, end: GridPoint)?
  private var marked = ""
  private var hostWatch: NSKeyValueObservation?

  init() {
    super.init(frame: .zero)
    focusRingType = .none
    setAccessibilityRole(.textArea)
    setAccessibilityLabel("Terminal")
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  private var painter: TerminalPainter { TerminalPainter(fonts: fonts, selectionColor: selectionColor) }

  private var cell: CGSize { fonts.cell }

  override var isFlipped: Bool { true }

  override var isOpaque: Bool { false }

  override var acceptsFirstResponder: Bool { !covered }

  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

  override func resetCursorRects() { addCursorRect(bounds, cursor: .iBeam) }

  func markDirty() {
    guard !covered, let terminal else { return }

    // oxlint-disable-next-line visor/comments -- the terminal numbers its changed rows in its new size
    // A mirrored pane that took another size draws every row in a new place, so its changed rows aren't enough.
    if fixedGrid, terminal.gridSize != drawnSize {
      needsDisplay = true

      return
    }

    // oxlint-disable-next-line visor/comments -- icons and emoji from other fonts can be taller than the terminal's own
    // A little more than the row, so what a taller glyph draws outside its row is drawn again too.
    for rows in terminal.changedRows().rangeView {
      setNeedsDisplay(
        CGRect(
          x: 0, y: CGFloat(rows.lowerBound) * cell.height - offsetY - 2, width: bounds.width,
          height: CGFloat(rows.count) * cell.height + 4))
    }
  }

  // MARK: Layout

  private func fontChanged() {
    fonts = TerminalFonts(size: fontSize)
    resized(force: true)
  }

  override func setFrameSize(_ size: NSSize) {
    super.setFrameSize(size)
    resized(force: false)
  }

  private func resized(force: Bool) {
    guard bounds.width > 0, bounds.height > 0 else { return }

    let fits = TerminalSize(columns: Int(bounds.width / cell.width), rows: Int(bounds.height / cell.height))

    guard force || fits.cols != grid.columns || fits.rows != grid.rows else {
      if fixedGrid { needsDisplay = true }

      return
    }

    grid = (fits.cols, fits.rows)

    if !fixedGrid {
      clearSelection()
      terminal?.resize(columns: fits.cols, rows: fits.rows, cellWidth: Int(cell.width), cellHeight: Int(cell.height))
    }

    onResize(fits.cols, fits.rows)
    needsDisplay = true
  }

  // MARK: Drawing

  private var focused: Bool { window?.isKeyWindow == true && window?.firstResponder === self }

  override func draw(_ dirtyRect: NSRect) {
    guard let terminal, let context = NSGraphicsContext.current?.cgContext else { return }

    let gridSize = terminal.gridSize

    drawnSize = gridSize

    // oxlint-disable-next-line visor/comments -- a Rex pane's emulator on the Mac owns its size
    // A mirrored pane keeps the size its own terminal has, so it shows its bottom and scrolls sideways.
    if fixedGrid {
      offsetX = painter.across(offsetX, columns: gridSize.columns, width: bounds.width)
      offsetY = max(CGFloat(gridSize.rows) * cell.height - bounds.height, 0)
    } else {
      (offsetX, offsetY) = (0, 0)
    }

    let painter = painter
    let span = painter.span(of: dirtyRect.offsetBy(dx: offsetX, dy: offsetY), grid: gridSize)
    let frame = terminal.frame(rows: span.rows)

    context.clear(dirtyRect)
    context.translateBy(x: -offsetX, y: -offsetY)
    painter.draw(frame, columns: span.columns, focused: focused && acceptsInput && marked.isEmpty, in: context)

    if !marked.isEmpty, let cursor = frame.cursor { drawMarked(at: painter.cursorBox(cursor), frame: frame) }
  }

  private func drawMarked(at box: CGRect, frame: TerminalFrame) {
    let text = NSAttributedString(
      string: marked,
      attributes: [
        .font: fonts.regular, .foregroundColor: frame.foreground.platformColor,
        .backgroundColor: frame.background.platformColor, .underlineStyle: NSUnderlineStyle.single.rawValue,
      ])

    text.draw(at: box.origin)
  }

  // MARK: Focus

  override func becomeFirstResponder() -> Bool {
    needsDisplay = true
    tookFocus()

    return super.becomeFirstResponder()
  }

  override func resignFirstResponder() -> Bool {
    needsDisplay = true

    return super.resignFirstResponder()
  }

  override func viewWillMove(toWindow next: NSWindow?) {
    let center = NotificationCenter.default

    for name in [NSWindow.didBecomeKeyNotification, NSWindow.didResignKeyNotification] {
      center.removeObserver(self, name: name, object: window)

      if let next { center.addObserver(self, selector: #selector(keyChanged), name: name, object: next) }
    }

    super.viewWillMove(toWindow: next)
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    hostWatch = window?.observe(\.firstResponder) { [weak self] _, _ in
      Task { @MainActor in self?.takeKeysFromHost() }
    }

    if wantsKeys { focus() }
  }

  // oxlint-disable-next-line visor/comments -- a pane with no view of its own to name gives its keys to the view hosting its page
  /// A pane hands its keys to the view that hosts its page when it has no view of its own to name, as when it is
  /// focused again from the sidebar. The terminal is what that pane types into, so it takes them from there.
  private func takeKeysFromHost() {
    guard wantsKeys, let holder = window?.firstResponder as? NSView,
      holder is PaneContainerView || holder.superview is PaneContainerView || holder === window?.contentView,
      isDescendant(of: holder)
    else { return }

    focus()
  }

  @objc private func keyChanged() {
    needsDisplay = true

    if focused { tookFocus() }
  }

  private func tookFocus() {
    focusedSince = ProcessInfo.processInfo.systemUptime
    takeSize()
  }

  // oxlint-disable-next-line visor/comments -- Rex gives a pane the size of whichever app asked for it last
  /// Rex's own app may have taken the pane's size since, so a mirrored pane asks for it again when it's focused.
  private func takeSize() {
    guard fixedGrid, window?.isKeyWindow == true, grid.columns > 0, grid.rows > 0 else { return }

    onResize(grid.columns, grid.rows)
  }

  private func focus() {
    guard let window, window.firstResponder !== self else { return }

    window.makeFirstResponder(self)
  }

  // MARK: Keys

  override func keyDown(with event: NSEvent) {
    if let onNavigate, let side = Self.paneMove(event), onNavigate(side) { return }

    guard let terminal, acceptsInput, !event.modifierFlags.contains(.command) else { return super.keyDown(with: event) }

    if marked.isEmpty, let key = Self.key(event) {
      clearSelection()
      send(terminal.encode(key.key, modifiers: key.modifiers))
      followOutput()

      return
    }

    interpretKeyEvents([event])
  }

  override func doCommand(by selector: Selector) {}

  // oxlint-disable-next-line visor/comments -- AppKit hands key equivalents to views before the main menu
  /// The window offers ⌘ keys to its views before the menu bar, so the terminal's own come here first.
  override func performKeyEquivalent(with event: NSEvent) -> Bool {
    let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)

    guard window?.firstResponder === self, flags.subtracting([.shift, .capsLock]) == .command else {
      return super.performKeyEquivalent(with: event)
    }

    let shifted = flags.contains(.shift)

    switch event.charactersIgnoringModifiers?.lowercased() {
    case "a" where !shifted: selectAll(nil)
    case "c" where !shifted && selection != nil: copy(nil)
    case "v" where !shifted: paste(nil)
    case "=", "+": biggerText(nil)
    case "-" where !shifted: smallerText(nil)
    case "0" where !shifted: usualText(nil)
    default: return super.performKeyEquivalent(with: event)
    }

    return true
  }

  override func menu(for event: NSEvent) -> NSMenu? {
    let menu = NSMenu()

    menu.addItem(withTitle: "Copy", action: #selector(copy(_:)), keyEquivalent: "")
    menu.addItem(withTitle: "Paste", action: #selector(paste(_:)), keyEquivalent: "")
    menu.addItem(withTitle: "Select all", action: #selector(selectAll(_:)), keyEquivalent: "")
    menu.addItem(.separator())
    menu.addItem(withTitle: "Bigger text", action: #selector(biggerText(_:)), keyEquivalent: "")
    menu.addItem(withTitle: "Smaller text", action: #selector(smallerText(_:)), keyEquivalent: "")
    menu.addItem(withTitle: "Usual text size", action: #selector(usualText(_:)), keyEquivalent: "")

    for item in menu.items { item.target = self }

    return menu
  }

  func validateMenuItem(_ item: NSMenuItem) -> Bool {
    let sizes = TerminalSettings.fontSizes

    switch item.action {
    case #selector(copy(_:)): return selection != nil
    case #selector(paste(_:)): return acceptsInput && NSPasteboard.general.string(forType: .string) != nil
    case #selector(selectAll(_:)): return terminal != nil
    case #selector(biggerText(_:)): return fontSize < sizes.upperBound
    case #selector(smallerText(_:)): return fontSize > sizes.lowerBound
    case #selector(usualText(_:)): return fontSize != CGFloat(TerminalSettings.defaultFontSize)
    default: return true
    }
  }

  @objc private func biggerText(_ sender: Any?) { setFontSize(fontSize + 1) }

  @objc private func smallerText(_ sender: Any?) { setFontSize(fontSize - 1) }

  @objc private func usualText(_ sender: Any?) { setFontSize(CGFloat(TerminalSettings.defaultFontSize)) }

  @objc func copy(_ sender: Any?) {
    guard let text = terminal?.selectedText(), !text.isEmpty else { return }

    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(text, forType: .string)
  }

  @objc override func selectAll(_ sender: Any?) {
    guard let terminal else { return }

    let size = terminal.gridSize

    guard size.columns > 0, size.rows > 0 else { return }

    select((0, 0), (size.columns - 1, size.rows - 1))
  }

  @objc func paste(_ sender: Any?) {
    guard acceptsInput, let text = NSPasteboard.general.string(forType: .string) else { return }

    clearSelection()
    paste(text)
    followOutput()
  }

  private func setFontSize(_ size: CGFloat) {
    let sizes = TerminalSettings.fontSizes
    let size = min(max(size.rounded(), sizes.lowerBound), sizes.upperBound)

    guard size != fontSize else { return }

    fontSize = size
    onFontSize(size)
  }

  private static func paneMove(_ event: NSEvent) -> PaneSide? {
    guard let chord = KeyChord(event) else { return nil }

    let keys = Keyboard.shared.preferences.keys
    let pairs: [(String, PaneSide)] = [
      ("nav.pane-left", .left), ("nav.pane-right", .right), ("nav.pane-up", .up), ("nav.pane-down", .down),
    ]

    return pairs.first { keys.sequences($0.0).contains([chord]) }?.1
  }

  private static let named: [UInt16: TerminalKey] = [
    53: .escape, 48: .tab, 36: .enter, 76: .enter, 51: .backspace, 117: .delete, 123: .left, 124: .right,
    125: .down, 126: .up, 115: .home, 119: .end, 116: .pageUp, 121: .pageDown,
  ]

  // oxlint-disable-next-line visor/comments -- macOS composes accented characters with Option; the iPhone sends it as Meta
  // Option is Meta, as on the iPhone's hardware keyboard, so Option and Control send the key itself
  // rather than the character macOS would compose.
  private static func key(_ event: NSEvent) -> (key: TerminalKey, modifiers: TerminalModifiers)? {
    let flags = event.modifierFlags
    var modifiers: TerminalModifiers = []

    if flags.contains(.control) { modifiers.insert(.control) }
    if flags.contains(.option) { modifiers.insert(.alt) }
    if flags.contains(.shift) { modifiers.insert(.shift) }

    if let named = named[event.keyCode] { return (named, modifiers) }

    guard modifiers.contains(.control) || modifiers.contains(.alt),
      let character = event.charactersIgnoringModifiers?.first
    else { return nil }

    return (.character(character), modifiers)
  }

  private func followOutput() {
    guard let terminal, !terminal.atBottom else { return }

    terminal.scrollToBottom()
    needsDisplay = true
  }

  // MARK: Text input

  func insertText(_ string: Any, replacementRange: NSRange) {
    guard let terminal else { return }

    clearSelection()
    marked = ""

    for character in Self.text(string) {
      if character == "\n" || character == "\r" {
        send(terminal.encode(.enter))
      } else {
        send(Array(String(character).utf8))
      }
    }

    followOutput()
    needsDisplay = true
  }

  func setMarkedText(_ string: Any, selectedRange: NSRange, replacementRange: NSRange) {
    marked = Self.text(string)
    if !marked.isEmpty { clearSelection() }
    needsDisplay = true
  }

  func unmarkText() {
    marked = ""
    needsDisplay = true
  }

  func selectedRange() -> NSRange { NSRange(location: NSNotFound, length: 0) }

  func markedRange() -> NSRange {
    marked.isEmpty ? NSRange(location: NSNotFound, length: 0) : NSRange(location: 0, length: marked.utf16.count)
  }

  func hasMarkedText() -> Bool { !marked.isEmpty }

  func attributedSubstring(forProposedRange range: NSRange, actualRange: NSRangePointer?) -> NSAttributedString? {
    nil
  }

  func validAttributesForMarkedText() -> [NSAttributedString.Key] { [] }

  func firstRect(forCharacterRange range: NSRange, actualRange: NSRangePointer?) -> NSRect {
    guard let window, let cursor = terminal?.frame(rows: 0..<0).cursor else { return .zero }

    let box = painter.cursorBox(cursor).offsetBy(dx: -offsetX, dy: -offsetY)

    return window.convertToScreen(convert(box, to: nil))
  }

  func characterIndex(for point: NSPoint) -> Int { 0 }

  private static func text(_ string: Any) -> String {
    (string as? NSAttributedString)?.string ?? (string as? String) ?? ""
  }

  // MARK: Mouse

  private func gridPoint(_ event: NSEvent) -> GridPoint {
    let point = convert(event.locationInWindow, from: nil)

    return painter.gridPoint(CGPoint(x: point.x + offsetX, y: point.y + offsetY))
  }

  override func mouseDown(with event: NSEvent) {
    window?.makeFirstResponder(self)
    onFocus?()

    guard let terminal else { return }

    let at = gridPoint(event)

    pressedAt = event.timestamp

    if event.clickCount == 2 {
      let word = TerminalPainter.word(around: at, in: terminal.frame())

      anchor = nil
      select(word.start, word.end)
    } else if event.clickCount == 3 {
      anchor = nil
      select((0, at.row), (max(terminal.gridSize.columns - 1, 0), at.row))
    } else {
      anchor = at
      clearSelection()
    }
  }

  override func mouseDragged(with event: NSEvent) {
    guard let anchor else { return }

    let at = gridPoint(event)

    guard selection != nil || at != anchor else { return }

    select(anchor, at)
  }

  override func mouseUp(with event: NSEvent) {
    defer { anchor = nil }

    guard let anchor, pressedAt > focusedSince, selection == nil, acceptsInput, let terminal else { return }

    send(terminal.click(column: anchor.column, row: anchor.row))
  }

  private func select(_ start: GridPoint, _ end: GridPoint) {
    let ordered = start.row < end.row || (start.row == end.row && start.column <= end.column)
    let (first, last) = ordered ? (start, end) : (end, start)

    selection = (first, last)
    terminal?.select(from: first, to: last)
    needsDisplay = true
  }

  private func clearSelection() {
    guard selection != nil else { return }

    selection = nil
    terminal?.clearSelection()
    needsDisplay = true
  }

  var keepsSideScroll: Bool { fixedGrid || terminal?.tracksMouse == true }

  // oxlint-disable-next-line visor/comments -- AppKit delivers trackpad momentum as scroll events
  // AppKit sends a flick's momentum as more scroll events, so they move the terminal like the fingers' own.
  override func scrollWheel(with event: NSEvent) {
    guard let terminal else { return }

    if event.phase == .began { scrollRemainder = 0 }

    if fixedGrid {
      let lines: CGFloat = event.hasPreciseScrollingDeltas ? 1 : cell.height
      let across = painter.across(
        offsetX - event.scrollingDeltaX * lines, columns: terminal.gridSize.columns, width: bounds.width)

      if across != offsetX {
        offsetX = across
        needsDisplay = true
      }
    }

    scrollRemainder += event.scrolled(rowHeight: cell.height)

    let rows = Int(scrollRemainder / cell.height)

    guard rows != 0 else { return }

    scrollRemainder -= CGFloat(rows) * cell.height

    let turns = terminal.scrollOrWheel(rows: -rows, at: gridPoint(event))

    if turns.isEmpty {
      needsDisplay = true
    } else {
      clearSelection()
      sendTurns(turns)
    }
  }

  override func magnify(with event: NSEvent) {
    if event.phase == .began || pinchSize == nil { pinchSize = fontSize }

    if let start = pinchSize { setFontSize(start * (1 + event.magnification)) }

    if event.phase == .ended || event.phase == .cancelled { pinchSize = nil }
  }
}
