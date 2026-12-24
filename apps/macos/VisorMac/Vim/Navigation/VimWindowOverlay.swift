import AppKit
import QuartzCore
import SwiftUI
import VisorKit

final class VimWindowOverlay: NSView {
  private static var overlays: [WeakOverlay] = []

  private struct WeakOverlay {
    weak var view: VimWindowOverlay?
  }

  private struct Drawing {
    let ring: CGRect
    let ringColor: Color
    let radius: CGFloat
    let badge: (mode: PromptMode, pending: String)?
  }

  private var drawing: Drawing?

  override init(frame: NSRect) {
    super.init(frame: frame)
    autoresizingMask = [.width, .height]
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override var isFlipped: Bool { true }

  override var isOpaque: Bool { false }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func layout() {
    super.layout()
    refresh()
  }

  static func attach(to window: NSWindow) {
    guard TextVim.ownsWindow(window), let content = window.contentView else { return }

    overlays.removeAll { $0.view == nil }

    if let existing = overlays.first(where: { $0.view?.window === window })?.view {
      if existing.superview !== content {
        existing.frame = content.bounds
        content.addSubview(existing, positioned: .above, relativeTo: nil)
      }

      existing.refresh()
      return
    }

    let overlay = VimWindowOverlay(frame: content.bounds)

    content.addSubview(overlay, positioned: .above, relativeTo: nil)
    overlays.append(WeakOverlay(view: overlay))
    overlay.refresh()
  }

  static func refreshAll() {
    overlays.removeAll { $0.view == nil }

    for entry in overlays { entry.view?.refresh() }
  }

  func refresh() {
    guard let window else { return clear() }

    if let content = window.contentView, superview === content, content.subviews.last !== self {
      content.addSubview(self, positioned: .above, relativeTo: nil)
    }

    guard Keyboard.shared.preferences.vim else { return clear() }

    if let textView = TextVim.shared.activeTextView, textView.window === window {
      guard !TextVim.shared.isStyledBySwiftUI, let container = TextVim.shared.styledContainer(for: textView) else {
        return clear()
      }

      let raw = visibleRect(of: container)

      guard !raw.isEmpty else { return clear() }

      let plain = Self.isPlainField(container)

      guard !plain || !hasVisibleContainer(for: container, rect: raw) else { return clear() }

      let rect = plain ? raw.insetBy(dx: -8, dy: -5).intersection(bounds) : raw
      let mode = TextVim.shared.mode
      let radius = min(CGFloat(VimFocusRing.shared.defaultRadius), rect.height / 2)

      let badge = container is NSTextField ? nil : (mode: mode, pending: TextVim.shared.pending)

      update(Drawing(ring: rect, ringColor: mode.ringColor, radius: radius, badge: badge))
      return
    }

    guard VimFocus.shared.showsRing, window.isKeyWindow || window === PaneWindows.main else { return clear() }

    guard let responder = window.firstResponder as? NSView else { return clear() }

    if let table = responder as? any KeyedRows, table.selectedRow >= 0 {
      guard !Self.drawsOwnRowRing(table) else { return clear() }

      let rowRect = table.rect(ofRow: table.selectedRow)
      let inSelf = convert(rowRect, from: table)
      let clipped = clipToScroll(inSelf, of: table)

      guard !clipped.isEmpty else { return clear() }

      update(Drawing(ring: clipped.insetBy(dx: 2, dy: 1), ringColor: Palette.blue, radius: Space.rowRadius, badge: nil))
      return
    }

    if responder is NSButton || responder is NSSegmentedControl || responder is NSSlider {
      let rect = visibleRect(of: responder)

      guard !rect.isEmpty else { return clear() }

      let radius = min(CGFloat(VimFocusRing.shared.defaultRadius), rect.height / 2)

      update(Drawing(ring: rect, ringColor: Palette.blue, radius: radius, badge: nil))
      return
    }

    clear()
  }

  override func draw(_ dirtyRect: NSRect) {
    guard let drawing else { return }

    let width = CGFloat(VimFocusRing.shared.width)
    let inset = drawing.ring.insetBy(dx: width / 2, dy: width / 2)

    guard inset.width > 0, inset.height > 0 else { return }

    let path = NSBezierPath(roundedRect: inset, xRadius: drawing.radius, yRadius: drawing.radius)

    path.lineWidth = width
    NSColor(drawing.ringColor).setStroke()
    path.stroke()

    if let badge = drawing.badge { drawBadge(mode: badge.mode, pending: badge.pending, in: drawing.ring) }
  }

  private func drawBadge(mode: PromptMode, pending: String, in rect: CGRect) {
    let title = pending.isEmpty ? mode.label : "\(mode.label) \(pending)"
    let font = NSFont.monospacedSystemFont(ofSize: 11.5, weight: .semibold)
    let attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: NSColor(mode.ringColor)]
    let size = (title as NSString).size(withAttributes: attrs)
    let width = ceil(size.width) + Space.md
    let height: CGFloat = 22
    let gap: CGFloat = 10
    let inside = rect.width >= width + 110 && rect.height >= height + 2
    let originX = inside ? rect.maxX - width - gap : max(4, rect.maxX - width)
    let originY = inside ? rect.midY - height / 2 : max(4, rect.minY - height - 6)
    let frame = CGRect(x: originX.rounded(), y: originY.rounded(), width: width, height: height)
    let pill = NSBezierPath(roundedRect: frame.insetBy(dx: 0.5, dy: 0.5), xRadius: Space.xs, yRadius: Space.xs)

    NSColor(Palette.panel).withAlphaComponent(0.95).setFill()
    pill.fill()
    pill.lineWidth = 1
    NSColor(mode.badgeBorderColor).setStroke()
    pill.stroke()

    let textPoint = CGPoint(
      x: frame.minX + (frame.width - size.width) / 2,
      y: frame.minY + (frame.height - size.height) / 2)

    (title as NSString).draw(at: textPoint, withAttributes: attrs)
  }

  private func update(_ next: Drawing) {
    drawing = next
    needsDisplay = true
  }

  private func clear() {
    guard drawing != nil else { return }

    drawing = nil
    needsDisplay = true
  }

  private func visibleRect(of view: NSView) -> CGRect {
    clipToScroll(convert(view.bounds, from: view), of: view)
  }

  private func clipToScroll(_ rect: CGRect, of view: NSView) -> CGRect {
    var clipped = rect.intersection(bounds)
    var ancestor = view.superview

    while let next = ancestor {
      if let clip = next as? NSClipView { clipped = clipped.intersection(convert(clip.bounds, from: clip)) }

      ancestor = next.superview
    }

    return clipped
  }

  private static func drawsOwnRowRing(_ view: NSView) -> Bool {
    if VimOwnRowRingView.contains(view) { return true }

    var node: NSView? = view

    while let current = node {
      if current.subviews.contains(where: { $0 is VimOwnRowRingView }) { return true }

      node = current.superview
    }

    return false
  }

  private static func isPlainField(_ container: NSView) -> Bool {
    if let field = container as? NSTextField { return !field.isBezeled && !field.drawsBackground }

    if let scroll = container as? NSScrollView { return !scroll.drawsBackground && scroll.borderType == .noBorder }

    return false
  }

  private func hasVisibleContainer(for container: NSView, rect raw: CGRect) -> Bool {
    var host: NSView?
    var ancestor = container.superview

    while let view = ancestor, view !== window?.contentView {
      let name = NSStringFromClass(type(of: view))

      if view is NSGlassEffectView || view is NSVisualEffectView || view is NSBox || name.contains("Glass") {
        if isFieldContainer(visibleRect(of: view), around: raw) { return true }
      }

      if host == nil, name.contains("Hosting") { host = view }

      if view is NSClipView || view is PaneContainerView { break }

      ancestor = view.superview
    }

    guard let hostView = host ?? container.superview, let hostLayer = hostView.layer else { return false }

    return hasVisibleBoxLayer(
      in: hostLayer, hostLayer: hostLayer, hostView: hostView, excluding: container.layer, around: raw, depth: 0)
  }

  private func hasVisibleBoxLayer(
    in layer: CALayer, hostLayer: CALayer, hostView: NSView, excluding: CALayer?, around raw: CGRect, depth: Int
  ) -> Bool {
    guard depth < 12, !layer.isHidden, layer.opacity > 0.01, layer !== excluding, layer !== self.layer else {
      return false
    }

    if layer !== hostLayer, Self.drawsVisibleBox(layer) {
      let inHost = layer.convert(layer.bounds, to: hostLayer)
      let box = convert(inHost, from: hostView)

      if isFieldContainer(box, around: raw) { return true }
    }

    for sublayer in layer.sublayers ?? [] {
      if hasVisibleBoxLayer(
        in: sublayer, hostLayer: hostLayer, hostView: hostView, excluding: excluding, around: raw, depth: depth + 1)
      {
        return true
      }
    }

    return false
  }

  private func isFieldContainer(_ box: CGRect, around raw: CGRect) -> Bool {
    guard !box.isEmpty, box.insetBy(dx: -1, dy: -1).contains(raw) else { return false }

    guard box.width >= raw.width + 4 || box.height >= raw.height + 4 else { return false }

    guard box.height <= max(raw.height + 140, raw.height * 3), box.height < bounds.height * 0.5 else { return false }

    return box.width <= raw.width + 240 && raw.minX - box.minX <= 120
  }

  private static func drawsVisibleBox(_ layer: CALayer) -> Bool {
    let name = NSStringFromClass(type(of: layer))

    if name.contains("Backdrop") || name.contains("Glass") || name.contains("Material") { return true }

    if let bg = layer.backgroundColor, bg.alpha > 0.01 { return true }

    if layer.borderWidth > 0, let border = layer.borderColor, border.alpha > 0.01 { return true }

    if let shape = layer as? CAShapeLayer {
      if let fill = shape.fillColor, fill.alpha > 0.01 { return true }

      if shape.lineWidth > 0, let stroke = shape.strokeColor, stroke.alpha > 0.01 { return true }
    }

    return layer.contents != nil && !name.contains("Text")
  }
}
