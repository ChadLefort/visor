import TerminalCore
import UIKit
import VisorKit

private enum SelectionEnd { case first, last }

private func - (point: CGPoint, by: CGPoint) -> CGPoint { CGPoint(x: point.x - by.x, y: point.y - by.y) }

final class TerminalCanvas: UIView, UIKeyInput {
  var terminal: Terminal? { didSet { resized(force: true) } }
  var send: ([UInt8]) -> Void = { _ in }
  var sendTurns: ([UInt8]) -> Void = { _ in }
  var onResize: (_ columns: Int, _ rows: Int) -> Void = { _, _ in }
  var takeModifiers: () -> TerminalModifiers = { [] }
  var onFontSize: (CGFloat) -> Void = { _ in }
  var selectionColor: TerminalColor?
  var fontSize = CGFloat(TerminalSettings.defaultFontSize) { didSet { if fontSize != oldValue { fontChanged() } } }
  var fixedGrid = false
  // oxlint-disable-next-line visor/comments -- keeps its rows while its pane is dragged, or every step would resize the real shell
  var holdsGrid = false { didSet { if holdsGrid != oldValue { setNeedsLayout() } } }
  var preview: Preview?
  private static let fadeHeight: CGFloat = 20
  private var offsetX: CGFloat = 0
  private var offsetY: CGFloat = 0

  private var fonts = TerminalFonts(size: CGFloat(TerminalSettings.defaultFontSize))
  private var painter: TerminalPainter { TerminalPainter(fonts: fonts, selectionColor: selectionColor) }
  var cell: CGSize { fonts.cell }
  private var needsRedraw = false
  private var grid = (columns: 0, rows: 0)
  private var scrollRemainder: CGFloat = 0
  private var velocity: CGFloat = 0
  private var wheelPoint = CGPoint.zero
  private var ticker: CADisplayLink?
  private var dragging = false
  private var pinchStart = CGFloat(TerminalSettings.defaultFontSize)
  private var selection: (start: GridPoint, end: GridPoint)?
  private var movingEnd: SelectionEnd?
  private lazy var editMenu = UIEditMenuInteraction(delegate: self)
  var focusesOnAppear = true
  var acceptsInput = true
  var openKeyboard: (() -> Bool)?

  init() {
    super.init(frame: .zero)
    isOpaque = true
    contentMode = .redraw
    isAccessibilityElement = true
    accessibilityLabel = "Terminal"
    accessibilityTraits = .allowsDirectInteraction
    addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
    addGestureRecognizer(UIPanGestureRecognizer(target: self, action: #selector(dragged)))
    addGestureRecognizer(UIPinchGestureRecognizer(target: self, action: #selector(pinched)))
    addGestureRecognizer(UILongPressGestureRecognizer(target: self, action: #selector(pressed)))
    addInteraction(editMenu)
    fontChanged()
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  // MARK: Layout

  private func fontChanged() {
    fonts = TerminalFonts(size: fontSize)
    resized(force: true)
  }

  override var isHidden: Bool {
    didSet {
      if !isHidden, needsRedraw {
        needsRedraw = false
        setNeedsDisplay()
      }
    }
  }

  func markDirty() {
    if isHidden {
      needsRedraw = true
      return
    }

    needsRedraw = false
    setNeedsDisplay()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()

    if window == nil {
      velocity = 0
      stopTicking()
    }

    guard window != nil, focusesOnAppear else { return }

    focusesOnAppear = false
    Task { _ = becomeFirstResponder() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    resized(force: false)
  }

  private func resized(force: Bool) {
    guard bounds.width > 0, bounds.height > 0 else { return }

    let fits = TerminalSize(columns: Int(bounds.width / cell.width), rows: Int(bounds.height / cell.height))
    let (columns, rows) = (fits.cols, fits.rows)

    guard force || (!holdsGrid && (columns != grid.columns || rows != grid.rows)) else { return markDirty() }

    grid = (columns, rows)

    if !fixedGrid, preview == nil {
      terminal?.resize(columns: columns, rows: rows, cellWidth: Int(cell.width), cellHeight: Int(cell.height))
    }

    onResize(columns, rows)
    markDirty()
  }

  // MARK: Drawing

  override func draw(_ rect: CGRect) {
    guard let terminal, let context = UIGraphicsGetCurrentContext() else { return }

    if let preview {
      let frame = terminal.frame()

      context.setFillColor(frame.background.cgColor)
      context.fill(bounds)

      return painter.drawPreview(
        frame, phoneColumns: preview.phoneColumns, focused: isFirstResponder, in: bounds.size, context: context)
    }

    let gridSize = terminal.gridSize

    if fixedGrid {
      let height = CGFloat(gridSize.rows) * cell.height

      offsetX = painter.across(offsetX, columns: gridSize.columns, width: bounds.width)
      offsetY = max(height - bounds.height, 0)
    } else {
      let cursor = holdsGrid ? terminal.frame(rows: 0..<0).cursor : nil

      offsetY = cursor.map { max(CGFloat($0.row + 1) * cell.height - bounds.height, 0) } ?? 0
    }

    let painter = painter
    let span = painter.span(of: rect.offsetBy(dx: offsetX, dy: offsetY), grid: gridSize)
    let frame = terminal.frame(rows: span.rows)

    context.setFillColor(frame.background.cgColor)
    context.fill(bounds)

    context.translateBy(x: -offsetX, y: -offsetY)

    painter.draw(frame, columns: span.columns, focused: isFirstResponder, in: context)

    drawHandles(in: context)

    if offsetY > 0 || terminal.hasRowsAbove { fadeTop(to: frame.background, in: context) }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI's soft scroll edge doesn't reach the terminal's own canvas
  /// SwiftUI's soft scroll edge doesn't reach this canvas, so rows that go on above it would stop in a hard line under
  /// the bar. A first row with nothing above it stays clear.
  private func fadeTop(to background: TerminalColor, in context: CGContext) {
    let color = background.platformColor
    let colors = [color.cgColor, color.withAlphaComponent(0).cgColor] as CFArray

    guard let gradient = CGGradient(colorsSpace: nil, colors: colors, locations: nil) else { return }

    context.translateBy(x: offsetX, y: offsetY)
    context.drawLinearGradient(gradient, start: .zero, end: CGPoint(x: 0, y: Self.fadeHeight), options: [])
  }

  // MARK: Gestures

  @objc private func tapped(_ tap: UITapGestureRecognizer) {
    guard selection == nil else { return clearSelection() }

    let opened = openKeyboard.map { $0() } ?? (!isFirstResponder && becomeFirstResponder())

    guard !opened, acceptsInput, let terminal else { return }

    let at = gridPoint(tap.location(in: self))

    send(terminal.click(column: at.column, row: at.row))
  }

  @objc private func dragged(_ pan: UIPanGestureRecognizer) {
    guard let terminal else { return }

    if pan.state == .began {
      movingEnd = handle(near: pan.location(in: self) - pan.translation(in: self))

      if movingEnd == nil, selection != nil { clearSelection() }
    }

    if let movingEnd {
      move(movingEnd, to: pan.location(in: self))

      if pan.state != .began && pan.state != .changed {
        self.movingEnd = nil
        showEditMenu()
      }

      return
    }

    if pan.state == .began {
      // The composer's field may hold the keyboard rather than this view.
      window?.endEditing(true)

      velocity = 0
    }

    if fixedGrid {
      let across = painter.across(
        offsetX - pan.translation(in: self).x, columns: terminal.gridSize.columns, width: bounds.width)

      if across != offsetX {
        offsetX = across
        setNeedsDisplay()
      }
    }

    scrollRemainder += pan.translation(in: self).y
    pan.setTranslation(.zero, in: self)
    wheelPoint = pan.location(in: self)

    dragging = pan.state == .began || pan.state == .changed

    if pan.state == .ended { velocity = pan.velocity(in: self).y }

    startTicking()
  }

  // Scrolling moves once a frame, however many touches came in it: the rows a drag or a flick has
  // gathered go to the scrollback, or to the program in one write, so a program like Claude Code
  // redraws once a frame rather than once a row.
  private func startTicking() {
    guard ticker == nil else { return }

    let link = CADisplayLink(target: self, selector: #selector(tick))

    link.add(to: .main, forMode: .common)
    ticker = link
  }

  @objc private func tick(_ link: CADisplayLink) {
    if velocity != 0 {
      let elapsed = link.targetTimestamp - link.timestamp

      scrollRemainder += velocity * elapsed
      // UIScrollView's normal deceleration: 0.998 a millisecond.
      velocity *= pow(0.998, elapsed * 1000)

      if abs(velocity) < 30 { velocity = 0 }
    }

    let rows = Int(scrollRemainder / cell.height)

    if rows != 0 {
      scrollRemainder -= CGFloat(rows) * cell.height
      scroll(rows: -rows)
    }

    if velocity == 0 && !dragging { stopTicking() }
  }

  private func stopTicking() {
    ticker?.invalidate()
    ticker = nil
  }

  private func scroll(rows: Int) {
    guard let terminal else { return }

    let turns = terminal.scrollOrWheel(rows: rows, at: gridPoint(wheelPoint))

    if turns.isEmpty {
      setNeedsDisplay()
    } else {
      sendTurns(turns)
    }
  }

  @objc private func pinched(_ pinch: UIPinchGestureRecognizer) {
    if pinch.state == .began { pinchStart = fontSize }

    let sizes = TerminalSettings.fontSizes
    let size = min(max((pinchStart * pinch.scale).rounded(), sizes.lowerBound), sizes.upperBound)

    if size != fontSize {
      fontSize = size
      onFontSize(size)
    }
  }

  // MARK: Typing

  override var canBecomeFirstResponder: Bool { acceptsInput }

  var onKeyboard: (Bool) -> Void = { _ in }

  override func becomeFirstResponder() -> Bool {
    defer { setNeedsDisplay() }

    let became = super.becomeFirstResponder()

    if became { onKeyboard(true) }

    return became
  }

  override func resignFirstResponder() -> Bool {
    defer { setNeedsDisplay() }

    let resigned = super.resignFirstResponder()

    if resigned { onKeyboard(false) }

    return resigned
  }

  var hasText: Bool { true }

  var autocorrectionType: UITextAutocorrectionType = .no
  var autocapitalizationType: UITextAutocapitalizationType = .none
  var spellCheckingType: UITextSpellCheckingType = .no
  var smartQuotesType: UITextSmartQuotesType = .no
  var smartDashesType: UITextSmartDashesType = .no
  var smartInsertDeleteType: UITextSmartInsertDeleteType = .no
  var keyboardAppearance: UIKeyboardAppearance = .dark
  var returnKeyType: UIReturnKeyType = .default
  var inlinePredictionType: UITextInlinePredictionType = .no

  func insertText(_ text: String) {
    guard let terminal else { return }

    let modifiers = takeModifiers()

    for character in text {
      if character == "\n" || character == "\r" {
        send(terminal.encode(.enter, modifiers: modifiers))
      } else if modifiers.isEmpty {
        send(Array(String(character).utf8))
      } else {
        send(terminal.encode(.character(character), modifiers: modifiers))
      }
    }

    followOutput()
  }

  func deleteBackward() {
    guard let terminal else { return }

    send(terminal.encode(.backspace, modifiers: takeModifiers()))
    followOutput()
  }

  func press(_ key: TerminalKey, modifiers: TerminalModifiers = []) {
    guard let terminal else { return }

    send(terminal.encode(key, modifiers: modifiers.union(takeModifiers())))
    followOutput()
  }

  func newline() {
    guard let terminal else { return }

    _ = takeModifiers()
    send(terminal.newline())
    followOutput()
  }

  private func followOutput() {
    guard let terminal, !terminal.atBottom else { return }

    terminal.scrollToBottom()
    setNeedsDisplay()
  }

  override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
    var handled = false

    for press in presses {
      guard let key = press.key, let mapped = Self.hardware(key) else { continue }

      self.press(mapped.key, modifiers: mapped.modifiers)
      handled = true
    }

    if !handled { super.pressesBegan(presses, with: event) }
  }

  private static func hardware(_ key: UIKey) -> (key: TerminalKey, modifiers: TerminalModifiers)? {
    var modifiers: TerminalModifiers = []

    if key.modifierFlags.contains(.control) { modifiers.insert(.control) }
    if key.modifierFlags.contains(.alternate) { modifiers.insert(.alt) }
    if key.modifierFlags.contains(.shift) { modifiers.insert(.shift) }

    let named: [UIKeyboardHIDUsage: TerminalKey] = [
      .keyboardEscape: .escape, .keyboardTab: .tab, .keyboardUpArrow: .up, .keyboardDownArrow: .down,
      .keyboardLeftArrow: .left, .keyboardRightArrow: .right, .keyboardHome: .home, .keyboardEnd: .end,
      .keyboardPageUp: .pageUp, .keyboardPageDown: .pageDown, .keyboardDeleteForward: .delete,
    ]

    if let named = named[key.keyCode] { return (named, modifiers) }

    // Text keys type through insertText, unless Control or Option needs the key itself.
    guard modifiers.contains(.control) || modifiers.contains(.alt),
      let character = key.charactersIgnoringModifiers.first
    else { return nil }

    return (.character(character), modifiers)
  }
}

extension TerminalCanvas {
  @objc private func pressed(_ press: UILongPressGestureRecognizer) {
    guard let terminal else { return }

    let at = gridPoint(press.location(in: self))

    switch press.state {
    case .began:
      let word = TerminalPainter.word(around: at, in: terminal.frame())

      select(word.start, word.end)
      UISelectionFeedbackGenerator().selectionChanged()
    case .changed:
      if let selection { select(selection.start, at) }
    case .ended: showEditMenu()
    default: break
    }
  }

  private func gridPoint(_ point: CGPoint) -> GridPoint {
    painter.gridPoint(CGPoint(x: point.x + offsetX, y: point.y + offsetY))
  }

  private func select(_ start: GridPoint, _ end: GridPoint) {
    selection = (start, end)
    terminal?.select(from: start, to: end)
    setNeedsDisplay()
  }

  private var ordered: (first: GridPoint, last: GridPoint)? {
    guard let selection else { return nil }

    let (start, end) = selection

    return (start.row, start.column) <= (end.row, end.column) ? (start, end) : (end, start)
  }

  private func handles() -> (first: CGPoint, last: CGPoint)? {
    guard let ordered else { return nil }

    return (
      CGPoint(
        x: CGFloat(ordered.first.column) * cell.width - offsetX,
        y: (CGFloat(ordered.first.row) + 0.5) * cell.height - offsetY),
      CGPoint(
        x: CGFloat(ordered.last.column + 1) * cell.width - offsetX,
        y: (CGFloat(ordered.last.row) + 0.5) * cell.height - offsetY)
    )
  }

  private func handle(near point: CGPoint) -> SelectionEnd? {
    guard let handles = handles() else { return nil }

    let first = hypot(point.x - handles.first.x, point.y - handles.first.y)
    let last = hypot(point.x - handles.last.x, point.y - handles.last.y)

    guard min(first, last) < 28 else { return nil }

    return first < last ? .first : .last
  }

  private func move(_ end: SelectionEnd, to point: CGPoint) {
    guard let ordered else { return }

    let at = gridPoint(point)

    editMenu.dismissMenu()

    switch end {
    case .first: select(at, ordered.last)
    case .last: select(ordered.first, (column: max(at.column - 1, 0), row: at.row))
    }
  }

  private func showEditMenu() {
    guard let handles = handles() else { return }

    editMenu.presentEditMenu(with: UIEditMenuConfiguration(identifier: nil, sourcePoint: handles.last))
  }

  private func drawHandles(in context: CGContext) {
    guard let ordered else { return }

    let first = CGPoint(x: CGFloat(ordered.first.column) * cell.width, y: CGFloat(ordered.first.row) * cell.height)
    let last = CGPoint(x: CGFloat(ordered.last.column + 1) * cell.width, y: CGFloat(ordered.last.row) * cell.height)
    let knob: CGFloat = 9

    context.setFillColor(tintColor.cgColor)
    context.fill(CGRect(x: first.x - 1, y: first.y, width: 2, height: cell.height))
    context.fillEllipse(in: CGRect(x: first.x - knob / 2, y: first.y - knob + 1, width: knob, height: knob))
    context.fill(CGRect(x: last.x - 1, y: last.y, width: 2, height: cell.height))
    context.fillEllipse(in: CGRect(x: last.x - knob / 2, y: last.y + cell.height - 1, width: knob, height: knob))
  }

  private func copySelection() {
    if let text = terminal?.selectedText(), !text.isEmpty { UIPasteboard.general.string = text }

    clearSelection()
  }

  private func clearSelection() {
    terminal?.clearSelection()
    selection = nil
    editMenu.dismissMenu()
    setNeedsDisplay()
  }
}

extension TerminalCanvas {
  struct Preview {
    let phoneColumns: Int?
  }
}

extension TerminalCanvas: UIEditMenuInteractionDelegate {
  func editMenuInteraction(
    _ interaction: UIEditMenuInteraction, menuFor configuration: UIEditMenuConfiguration,
    suggestedActions: [UIMenuElement]
  ) -> UIMenu? {
    UIMenu(children: [
      UIAction(title: "Copy", image: UIImage(systemName: "doc.on.doc")) { [weak self] _ in self?.copySelection() }
    ])
  }
}
