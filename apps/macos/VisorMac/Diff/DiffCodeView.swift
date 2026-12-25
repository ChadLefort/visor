import AppKit
import CoreText
import VisorKit

final class DiffCodeView: NSView, VimReadingTarget {
  private struct Wash {
    let line: Int
    let from: CGFloat
    let to: CGFloat
    let color: CGColor
  }

  private struct Drawn {
    let number: CTLine?
    let mark: CTLine?
    let breaks: [CFRange]?
    let lines: [CTLine]
    let washes: [Wash]

    func wraps(at other: [CFRange]?) -> Bool {
      guard let breaks, let other else { return breaks == nil && other == nil }

      return breaks.elementsEqual(other) { $0.location == $1.location && $0.length == $1.length }
    }
  }

  private static let ink = NSAttributedString.Key(kCTForegroundColorAttributeName as String)
  private static let underline = NSAttributedString.Key(kCTUnderlineStyleAttributeName as String)

  var hover: (DiffCell?) -> Void = { _ in }
  var comment: ((PatchFile.Line) -> Void)?
  private var code: DiffCode?
  private var selection: DiffSelection?
  private var highlight: CodeHighlight?
  private var ink = DiffInk.current
  private var drawn: [DiffCell: Drawn] = [:]
  private var hovered: DiffCell?

  override var isFlipped: Bool { true }
  override var acceptsFirstResponder: Bool { true }
  override var mouseDownCanMoveWindow: Bool { false }

  override init(frame: NSRect) {
    super.init(frame: frame)
    wantsLayer = true
    clipsToBounds = true
    layerContentsRedrawPolicy = .onSetNeedsDisplay
    focusRingType = .none
    addTrackingArea(
      NSTrackingArea(
        rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect], owner: self))
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  func show(_ code: DiffCode, selection: DiffSelection, highlight: CodeHighlight?, ink: DiffInk) {
    guard self.code !== code || self.ink !== ink || self.highlight != highlight else { return }

    self.code = code
    self.selection = selection
    self.highlight = highlight
    self.ink = ink
    selection.shows(in: self)
    drawn = [:]
    needsDisplay = true
  }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if window == nil {
      drawn = [:]
      point(at: nil)
      layer?.contents = nil
    } else {
      needsDisplay = true
    }
  }

  override func setFrameSize(_ size: NSSize) {
    let resized = size.width != frame.width

    super.setFrameSize(size)

    guard resized else { return }

    needsDisplay = true
    window?.invalidateCursorRects(for: self)
  }

  // MARK: Drawing

  override func draw(_ dirtyRect: NSRect) {
    guard let code, let context = NSGraphicsContext.current?.cgContext, bounds.width > 0 else { return }

    // oxlint-disable-next-line visor/comments -- AppKit's dirty rect may reach past a view's bounds
    let dirty = dirtyRect.intersection(bounds)

    guard !dirty.isEmpty else { return }

    code.fit(to: bounds.width)
    context.textMatrix = CGAffineTransform(scaleX: 1, y: -1)

    for row in code.fit.rows(in: dirty.minY...dirty.maxY) {
      for column in code.columns { draw(DiffCell(row: row, column: column), of: code, in: context) }
    }

    if code.columns.count == 2 {
      let right = code.frame(of: DiffCell(row: 0, column: .right))

      context.setFillColor(ink.rule)
      context.fill(CGRect(x: right.minX - 1, y: dirty.minY, width: 1, height: dirty.height))
    }
  }

  private func draw(_ cell: DiffCell, of code: DiffCode, in context: CGContext) {
    let frame = code.frame(of: cell)

    guard let side = code.side(cell) else {
      ink.hatch.setFill()
      frame.fill()

      return
    }

    if let wash = ink.lineWash(side.line.kind) {
      context.setFillColor(wash)
      context.fill(frame)
    }

    let drawn = drawn(cell, side, of: code)
    let text = frame.minX + DiffMetrics.gutter

    for wash in drawn.washes {
      context.setFillColor(wash.color)
      context.fill(line(wash.line, in: frame, from: text + wash.from, to: text + wash.to))
    }

    drawSelection(cell, side, drawn, of: code, in: context)

    let baseline = frame.minY + DiffMetrics.baseline

    if let number = drawn.number {
      let width = CTLineGetTypographicBounds(number, nil, nil, nil)

      show(number, at: CGPoint(x: frame.minX + DiffMetrics.numberWidth - width, y: baseline), in: context)
    }

    if let mark = drawn.mark {
      show(mark, at: CGPoint(x: frame.minX + DiffMetrics.markStart, y: baseline), in: context)
    }

    for (index, line) in drawn.lines.enumerated() {
      show(line, at: CGPoint(x: text, y: baseline + CGFloat(index) * DiffMetrics.lineStep), in: context)
    }
  }

  private func drawSelection(
    _ cell: DiffCell, _ side: DiffSide, _ drawn: Drawn, of code: DiffCode, in context: CGContext
  ) {
    guard let selection, selection.column == cell.column,
      let range = selection.range(block: code.place, row: cell.row, length: side.text.utf16.count)
    else { return }

    let frame = code.frame(of: cell)
    let text = frame.minX + DiffMetrics.gutter

    context.setFillColor(ink.selected)

    for (index, piece) in drawn.lines.enumerated() {
      let own = CTLineGetStringRange(piece)
      let start = max(range.lowerBound, own.location)
      let end = min(range.upperBound, own.location + own.length)
      let last = index == drawn.lines.count - 1
      let runsOn = last && selection.endsLine(block: code.place, row: cell.row)

      guard start < end || (runsOn && start <= end) else { continue }

      let from = CTLineGetOffsetForStringIndex(piece, start, nil)
      let to = CTLineGetOffsetForStringIndex(piece, end, nil) + (runsOn ? DiffMetrics.advance : 0)

      context.fill(line(index, in: frame, from: text + from, to: text + to))
    }
  }

  private func line(_ index: Int, in frame: CGRect, from: CGFloat, to: CGFloat) -> CGRect {
    CGRect(
      x: from, y: frame.minY + DiffMetrics.textTop + CGFloat(index) * DiffMetrics.lineStep, width: max(to - from, 0),
      height: DiffMetrics.textHeight)
  }

  private func show(_ line: CTLine, at point: CGPoint, in context: CGContext) {
    context.textPosition = point
    CTLineDraw(line, context)
  }

  private func drawn(_ cell: DiffCell, _ side: DiffSide, of code: DiffCode) -> Drawn {
    let breaks = code.fit.breaks[cell]

    if let known = drawn[cell], known.wraps(at: breaks) { return known }

    let kind = side.line.kind
    let word = changedWord(side)
    let (text, marked) = attributed(side, word: word)
    let lines =
      breaks.map { ranges in
        let typesetter = CTTypesetterCreateWithAttributedString(text)

        return ranges.map { CTTypesetterCreateLine(typesetter, $0) }
      } ?? [CTLineCreateWithAttributedString(text)]
    let made = Drawn(
      number: code.number(cell).map { plain(String($0), ink.dim) },
      mark: kind == .added ? plain("+", ink.tint(kind)) : kind == .removed ? plain("−", ink.tint(kind)) : nil,
      breaks: breaks,
      lines: lines,
      washes: (marked + (word.map { [($0, ink.wordWash(kind))] } ?? [])).flatMap { range, color in
        washes(range, color, over: lines)
      })

    drawn[cell] = made

    return made
  }

  private func washes(_ range: NSRange, _ color: CGColor, over lines: [CTLine]) -> [Wash] {
    lines.enumerated().compactMap { index, line in
      let own = CTLineGetStringRange(line)
      let start = max(range.location, own.location)
      let end = min(range.upperBound, own.location + own.length)

      guard start < end else { return nil }

      return Wash(
        line: index, from: CTLineGetOffsetForStringIndex(line, start, nil),
        to: CTLineGetOffsetForStringIndex(line, end, nil), color: color)
    }
  }

  private func changedWord(_ side: DiffSide) -> NSRange? {
    guard let other = side.counterpart else { return nil }

    let text = side.text
    let found =
      side.line.kind == .removed ? WordDiff.changed(text, other)?.old : WordDiff.changed(other, text)?.new

    guard let found, !found.isEmpty else { return nil }

    let start = text.index(text.startIndex, offsetBy: found.lowerBound)
    let end = text.index(start, offsetBy: found.count)

    return NSRange(start..<end, in: text)
  }

  private func attributed(_ side: DiffSide, word: NSRange?) -> (NSAttributedString, [(NSRange, CGColor)]) {
    let kind = side.line.kind
    let text = NSMutableAttributedString(
      string: side.text,
      attributes: [
        .font: DiffMetrics.fonts.regular, .paragraphStyle: DiffMetrics.paragraph, Self.ink: ink.plain(kind),
      ])
    var marked: [(NSRange, CGColor)] = []
    var start = 0

    if let word { text.addAttribute(Self.ink, value: ink.word(nil, kind), range: word) }

    for token in highlight?.tokens(line: side.index, text: side.text) ?? [] {
      let range = NSRange(location: start, length: token.text.utf16.count)

      start = range.upperBound

      if !token.color.isEmpty {
        text.addAttribute(Self.ink, value: ink.color(token.color), range: range)

        if let changed = word.flatMap(range.intersection), changed.length > 0 {
          text.addAttribute(Self.ink, value: ink.word(token.color, kind), range: changed)
        }
      }

      if token.bold || token.italic {
        text.addAttribute(
          .font, value: DiffMetrics.fonts.face(bold: token.bold, italic: token.italic), range: range)
      }

      if token.underline { text.addAttribute(Self.underline, value: CTUnderlineStyle.single.rawValue, range: range) }

      if let background = token.background { marked.append((range, ink.color(background))) }
    }

    return (text, marked)
  }

  private func plain(_ text: String, _ color: CGColor) -> CTLine {
    CTLineCreateWithAttributedString(
      NSAttributedString(string: text, attributes: [.font: DiffMetrics.fonts.regular, Self.ink: color]))
  }

  // MARK: Pointer

  override func resetCursorRects() {
    guard let code, bounds.width > 0 else { return }

    code.fit(to: bounds.width)

    for column in code.columns {
      let cell = code.frame(of: DiffCell(row: 0, column: column))

      addCursorRect(
        CGRect(
          x: cell.minX + DiffMetrics.gutter, y: 0, width: max(cell.width - DiffMetrics.gutter, 0),
          height: bounds.height), cursor: .iBeam)
    }
  }

  override func mouseMoved(with event: NSEvent) { point(at: convert(event.locationInWindow, from: nil)) }

  override func mouseEntered(with event: NSEvent) { point(at: convert(event.locationInWindow, from: nil)) }

  override func mouseExited(with event: NSEvent) { point(at: nil) }

  private func point(at place: NSPoint?) {
    let next = place.flatMap { bounds.contains($0) ? cell(at: $0) : nil }

    guard next != hovered else { return }

    hovered = next
    hover(next)
  }

  private func cell(at place: NSPoint) -> DiffCell? {
    code.map { DiffCell(row: $0.fit.row(at: place.y), column: $0.column(at: place.x)) }
  }

  // MARK: Selection

  override func mouseDown(with event: NSEvent) {
    guard let selection, let code else { return }

    window?.makeFirstResponder(self)

    let place = convert(event.locationInWindow, from: nil)
    let column = code.column(at: place.x)

    guard let spot = spot(at: place, in: column) else { return }

    if event.modifierFlags.contains(.shift), !selection.isEmpty { return selection.extend(to: spot) }

    let text = code.side(DiffCell(row: spot.row, column: column))?.text ?? ""
    let picked: NSRange? =
      switch event.clickCount {
      case 2: NSAttributedString(string: text).doubleClick(at: min(spot.offset, max(text.utf16.count - 1, 0)))
      case 3...: NSRange(location: 0, length: text.utf16.count)
      default: nil
      }

    guard let picked, !text.isEmpty else { return selection.begin(at: spot, in: column) }

    selection.begin(at: .init(block: spot.block, row: spot.row, offset: picked.location), in: column)
    selection.extend(to: .init(block: spot.block, row: spot.row, offset: picked.upperBound))
  }

  override func mouseDragged(with event: NSEvent) {
    autoscroll(with: event)

    guard let selection, let view = selection.view(nearest: event.locationInWindow),
      let spot = view.spot(at: view.convert(event.locationInWindow, from: nil), in: selection.column)
    else { return }

    selection.extend(to: spot)
  }

  override func resignFirstResponder() -> Bool {
    selection?.clear()

    return super.resignFirstResponder()
  }

  private func spot(at place: NSPoint, in column: DiffColumn) -> DiffSelection.Spot? {
    guard let code else { return nil }

    let row = code.fit.row(at: place.y)
    let cell = DiffCell(row: row, column: column)

    guard let side = code.side(cell) else { return .init(block: code.place, row: row, offset: 0) }

    let frame = code.frame(of: cell)
    let lines = drawn(cell, side, of: code).lines
    let line = min(
      max(Int((place.y - frame.minY - DiffMetrics.textTop) / DiffMetrics.lineStep), 0), lines.count - 1)
    let offset = CTLineGetStringIndexForPosition(
      lines[line], CGPoint(x: max(place.x - frame.minX - DiffMetrics.gutter, 0), y: 0))

    return .init(block: code.place, row: row, offset: max(offset, 0))
  }

  @objc func copy(_ sender: Any?) {
    guard let selection, !selection.isEmpty else { return }

    Clipboard.copy(selection.text)
  }

  override func selectAll(_ sender: Any?) { selection?.selectAll(in: selection?.column ?? .left) }

  override func menu(for event: NSEvent) -> NSMenu? {
    let menu = NSMenu()

    if selection?.isEmpty == false {
      menu.addItem(withTitle: "Copy", action: #selector(copy(_:)), keyEquivalent: "").target = self
    }

    if comment != nil, let cell = cell(at: convert(event.locationInWindow, from: nil)), code?.side(cell) != nil {
      let item = menu.addItem(
        withTitle: "Comment on this line", action: #selector(commentFromMenu(_:)), keyEquivalent: "")

      item.target = self
      item.representedObject = cell
    }

    return menu.items.isEmpty ? nil : menu
  }

  @objc private func commentFromMenu(_ item: NSMenuItem) {
    guard let cell = item.representedObject as? DiffCell, let line = code?.side(cell)?.line else { return }

    comment?(line)
  }

  // MARK: Keys

  func read(_ motion: VimMotion, count: Int) -> Bool {
    enclosingScrollView.map { VimScroller.scroll($0, by: motion, count: count) } ?? false
  }

  // MARK: Accessibility

  override func isAccessibilityElement() -> Bool { false }

  override func accessibilityChildren() -> [Any]? {
    guard let code else { return nil }

    let cells = code.rows.indices.flatMap { row in code.columns.map { DiffCell(row: row, column: $0) } }

    return cells.compactMap { cell in code.side(cell).map { spoken($0.line, at: code.frame(of: cell)) } }
  }

  private func spoken(_ line: PatchFile.Line, at frame: CGRect) -> NSAccessibilityElement {
    let element = NSAccessibilityElement()
    let label =
      switch line.kind {
      case .added: "Added: \(line.text)"
      case .removed: "Removed: \(line.text)"
      case .context, .note: line.text
      }

    element.setAccessibilityRole(.staticText)
    element.setAccessibilityParent(self)
    element.setAccessibilityLabel(label)
    element.setAccessibilityFrame(NSAccessibility.screenRect(fromView: self, rect: frame))

    if let comment {
      element.setAccessibilityCustomActions([
        NSAccessibilityCustomAction(name: "Comment") {
          comment(line)

          return true
        }
      ])
    }

    return element
  }
}

extension DiffCodeView: NSMenuItemValidation {
  func validateMenuItem(_ item: NSMenuItem) -> Bool {
    item.action == #selector(copy(_:)) ? selection?.isEmpty == false : true
  }
}
