import TerminalCore
import UIKit
import VisorKit

/// Draws a terminal with Core Text and takes its typing: the software keyboard, a hardware one, the
/// keyboard row above it, and dictation. A drag scrolls the scrollback, or selects in select mode,
/// and a pinch changes the font size.
final class TerminalCanvas: UIView, UIKeyInput {
  var terminal: Terminal? { didSet { resized(force: true) } }
  var send: ([UInt8]) -> Void = { _ in }
  var onResize: (_ columns: Int, _ rows: Int) -> Void = { _, _ in }
  /// Modifiers the keyboard row holds for the next key; reading them lets go of a one-shot one.
  var takeModifiers: () -> TerminalModifiers = { [] }
  var onFontSize: (CGFloat) -> Void = { _ in }
  var selecting = false {
    didSet { if !selecting { selectionStart = nil } }
  }
  var selectionColor: TerminalColor?
  var fontSize = CGFloat(TerminalSettings.defaultFontSize) { didSet { if fontSize != oldValue { fontChanged() } } }
  /// Keeps the terminal's own size, a Rex terminal's, which follows the Mac's or the phone's as Rex
  /// gives it to one, and shows the part around the cursor: the bottom rows, and sideways by
  /// dragging. `onResize` still hears the size that would fill the view, to ask for.
  var fixedGrid = false
  private var offsetX: CGFloat = 0
  private var offsetY: CGFloat = 0

  private var font = UIFont.monospacedSystemFont(ofSize: CGFloat(TerminalSettings.defaultFontSize), weight: .regular)
  private var boldFont = UIFont.monospacedSystemFont(ofSize: CGFloat(TerminalSettings.defaultFontSize), weight: .bold)
  private(set) var cell = CGSize(width: 8, height: 16)
  private var grid = (columns: 0, rows: 0)
  private var scrollRemainder: CGFloat = 0
  /// Points a second a flick still scrolls at, slowing as it goes.
  private var velocity: CGFloat = 0
  private var wheelPoint = CGPoint.zero
  private var ticker: CADisplayLink?
  private var dragging = false
  private var pinchStart = CGFloat(TerminalSettings.defaultFontSize)
  private var selectionStart: (column: Int, row: Int)?
  /// Takes the keyboard once it's on screen, as a terminal opened to type in should.
  var focusesOnAppear = true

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
    fontChanged()
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  // MARK: Layout

  // JetBrains Mono, the face the web app's terminal draws with, once Fonts.register() has run, falling
  // back to the Nerd Font glyphs for prompt icons and powerline symbols, as the web's terminal does.
  private func fontChanged() {
    let glyphs = UIFontDescriptor(fontAttributes: [.family: Fonts.glyphs])
    let face = UIFont(name: "JetBrainsMono-Regular", size: fontSize).map {
      UIFont(descriptor: $0.fontDescriptor.addingAttributes([.cascadeList: [glyphs]]), size: fontSize)
    }

    font = face ?? .monospacedSystemFont(ofSize: fontSize, weight: .regular)
    boldFont =
      face.map {
        UIFont(
          descriptor: $0.fontDescriptor.addingAttributes([
            .traits: [UIFontDescriptor.TraitKey.weight: UIFont.Weight.bold]
          ]),
          size: fontSize)
      } ?? .monospacedSystemFont(ofSize: fontSize, weight: .bold)

    let width = ("M" as NSString).size(withAttributes: [.font: font]).width

    cell = CGSize(width: ceil(width * 100) / 100, height: ceil(font.lineHeight))
    resized(force: true)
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

    guard force || columns != grid.columns || rows != grid.rows else { return setNeedsDisplay() }

    grid = (columns, rows)

    if !fixedGrid {
      terminal?.resize(columns: columns, rows: rows, cellWidth: Int(cell.width), cellHeight: Int(cell.height))
    }

    onResize(columns, rows)
    setNeedsDisplay()
  }

  // MARK: Drawing

  override func draw(_ rect: CGRect) {
    guard let terminal, let context = UIGraphicsGetCurrentContext() else { return }

    let frame = terminal.frame()

    context.setFillColor(frame.background.cgColor)
    context.fill(bounds)

    if fixedGrid {
      let height = CGFloat(frame.rows.count) * cell.height

      offsetX = min(offsetX, max(CGFloat(frame.columns) * cell.width - bounds.width, 0))
      offsetY = max(height - bounds.height, 0)
      context.translateBy(x: -offsetX, y: -offsetY)
    }

    for (row, cells) in frame.rows.enumerated() {
      let y = CGFloat(row) * cell.height

      guard y < rect.maxY, y + cell.height > rect.minY else { continue }

      drawBackgrounds(cells, y: y, frame: frame, in: context)
      drawText(cells, y: y, frame: frame)
    }

    if let cursor = frame.cursor { drawCursor(cursor, frame: frame, in: context) }
  }

  private func colors(
    of cell: TerminalCell, in frame: TerminalFrame
  ) -> (foreground: TerminalColor, background: TerminalColor?) {
    var foreground = cell.foreground ?? frame.foreground
    var background = cell.background

    if cell.inverse {
      (foreground, background) = (background ?? frame.background, foreground)
    }

    if cell.selected, let selectionColor { background = selectionColor }

    return (foreground, background)
  }

  private func drawBackgrounds(_ cells: [TerminalCell], y: CGFloat, frame: TerminalFrame, in context: CGContext) {
    for (column, item) in cells.enumerated() {
      guard let background = colors(of: item, in: frame).background else { continue }

      context.setFillColor(background.cgColor)
      context.fill(CGRect(x: CGFloat(column) * cell.width, y: y, width: cell.width + 0.5, height: cell.height))
    }
  }

  // Runs of plain ASCII cells in one style draw as one string; anything wider draws in its own
  // cell, so a wide character or a symbol from a fallback font can't push the grid out of line.
  private func drawText(_ cells: [TerminalCell], y: CGFloat, frame: TerminalFrame) {
    var column = 0

    while column < cells.count {
      let first = cells[column]

      if first.text.isEmpty || first.invisible {
        column += 1

        continue
      }

      var text = first.text
      var end = column + 1

      if first.text.allSatisfy(\.isASCII) {
        while end < cells.count, Self.sameRun(first, cells[end]) {
          text += cells[end].text.isEmpty ? " " : cells[end].text
          end += 1
        }
      }

      NSAttributedString(string: Self.asText(text), attributes: attributes(for: first, frame: frame))
        .draw(at: CGPoint(x: CGFloat(column) * cell.width, y: y))
      column = end
    }
  }

  // A symbol that's text unless asked otherwise, like Claude Code's ⏺, draws as text, as a desktop
  // terminal shows it; an emoji like ✅, or one a program asked for in colour, keeps its colour.
  private static func asText(_ text: String) -> String {
    guard text.unicodeScalars.count == 1, let scalar = text.unicodeScalars.first, !scalar.isASCII,
      scalar.properties.isEmoji, !scalar.properties.isEmojiPresentation
    else { return text }

    return text + "\u{FE0E}"
  }

  private static func sameRun(_ first: TerminalCell, _ next: TerminalCell) -> Bool {
    (next.text.isEmpty || next.text.allSatisfy(\.isASCII)) && next.foreground == first.foreground
      && next.background == first.background && next.bold == first.bold && next.italic == first.italic
      && next.underline == first.underline && next.strikethrough == first.strikethrough
      && next.inverse == first.inverse && next.faint == first.faint && next.selected == first.selected
      && !next.invisible
  }

  private func attributes(for item: TerminalCell, frame: TerminalFrame) -> [NSAttributedString.Key: Any] {
    let color = colors(of: item, in: frame).foreground.uiColor.withAlphaComponent(item.faint ? 0.6 : 1)
    var face = item.bold ? boldFont : font

    if item.italic, let italic = face.fontDescriptor.withSymbolicTraits(.traitItalic) {
      face = UIFont(descriptor: italic, size: fontSize)
    }

    var attributes: [NSAttributedString.Key: Any] = [.font: face, .foregroundColor: color]

    if item.underline { attributes[.underlineStyle] = NSUnderlineStyle.single.rawValue }
    if item.strikethrough { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }

    return attributes
  }

  private func drawCursor(_ cursor: TerminalCursor, frame: TerminalFrame, in context: CGContext) {
    let box = CGRect(
      x: CGFloat(cursor.column) * cell.width, y: CGFloat(cursor.row) * cell.height, width: cell.width,
      height: cell.height)
    let color = (frame.cursorColor ?? frame.foreground).cgColor

    context.setFillColor(color)
    context.setStrokeColor(color)

    switch isFirstResponder ? cursor.shape : .hollow {
    case .bar: context.fill(CGRect(x: box.minX, y: box.minY, width: 2, height: box.height))
    case .underline: context.fill(CGRect(x: box.minX, y: box.maxY - 2, width: box.width, height: 2))
    case .hollow: context.stroke(box.insetBy(dx: 0.5, dy: 0.5), width: 1)
    case .block:
      context.fill(box)

      let row = frame.rows.indices.contains(cursor.row) ? frame.rows[cursor.row] : []

      if row.indices.contains(cursor.column), !row[cursor.column].text.isEmpty {
        NSAttributedString(
          string: row[cursor.column].text, attributes: [.font: font, .foregroundColor: frame.background.uiColor]
        )
        .draw(at: box.origin)
      }
    }
  }

  // MARK: Gestures

  @objc private func tapped() {
    if !isFirstResponder { becomeFirstResponder() }
  }

  @objc private func dragged(_ pan: UIPanGestureRecognizer) {
    guard let terminal else { return }

    if selecting {
      let point = pan.location(in: self)
      let at = (column: Int((point.x + offsetX) / cell.width), row: Int((point.y + offsetY) / cell.height))

      if pan.state == .began { selectionStart = at }
      if let start = selectionStart { terminal.select(from: start, to: at) }

      setNeedsDisplay()

      return
    }

    // Scrolling is for reading, so the keyboard gets out of the way, and a flick in progress stops.
    if pan.state == .began {
      if isFirstResponder { resignFirstResponder() }

      velocity = 0
    }

    if fixedGrid {
      offsetX = max(offsetX - pan.translation(in: self).x, 0)
      setNeedsDisplay()
    }

    // Up the screen is newer output, as in any scroll view.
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

  // A program on the whole screen, like Claude Code, scrolls itself, so the rows go to it.
  private func scroll(rows: Int) {
    guard let terminal else { return }

    let turns = terminal.wheel(
      rows: rows, column: Int((wheelPoint.x + offsetX) / cell.width),
      row: Int((wheelPoint.y + offsetY) / cell.height))

    if turns.isEmpty {
      terminal.scroll(by: rows)
      setNeedsDisplay()
    } else {
      send(turns)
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

  override var canBecomeFirstResponder: Bool { true }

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

  /// A key from the row or a hardware keyboard, with the row's held modifiers added.
  func press(_ key: TerminalKey, modifiers: TerminalModifiers = []) {
    guard let terminal else { return }

    send(terminal.encode(key, modifiers: modifiers.union(takeModifiers())))
    followOutput()
  }

  private func followOutput() {
    guard let terminal, !terminal.atBottom else { return }

    terminal.scrollToBottom()
    setNeedsDisplay()
  }

  // A hardware keyboard's keys that aren't text: arrows, Escape, Tab, and Control or Option with a key.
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

extension TerminalColor {
  var uiColor: UIColor {
    UIColor(red: CGFloat(red) / 255, green: CGFloat(green) / 255, blue: CGFloat(blue) / 255, alpha: 1)
  }

  var cgColor: CGColor { uiColor.cgColor }
}
