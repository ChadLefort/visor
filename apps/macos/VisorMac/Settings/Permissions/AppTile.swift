import AppKit
import SwiftUI

struct AppTile: NSViewRepresentable {
  func makeNSView(context: Context) -> AppTileView { AppTileView(bundle: Bundle.main.bundleURL) }

  func updateNSView(_ view: AppTileView, context: Context) {}
}

final class AppTileView: NSView, NSDraggingSource {
  static var appName: String {
    let info = Bundle.main.infoDictionary

    return info?["CFBundleDisplayName"] as? String ?? info?["CFBundleName"] as? String ?? "Visor"
  }

  private let bundle: URL
  private let icon: NSImage
  private let name: String
  private var pressed: NSEvent?

  init(bundle: URL) {
    self.bundle = bundle
    icon = NSWorkspace.shared.icon(forFile: bundle.path)
    name = Self.appName
    super.init(frame: .zero)
    setAccessibilityRole(.button)
    setAccessibilityLabel("\(name), drag into the list")
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override var intrinsicContentSize: NSSize { NSSize(width: NSView.noIntrinsicMetric, height: 44) }

  // oxlint-disable-next-line visor/comments -- the guide panel never becomes key, so the first click has to count
  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

  override var mouseDownCanMoveWindow: Bool { false }

  override func resetCursorRects() { addCursorRect(bounds, cursor: .openHand) }

  override func draw(_ dirtyRect: NSRect) {
    let dark = effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
    let tile = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), xRadius: 10, yRadius: 10)

    NSColor(white: dark ? 0.2 : 0.9, alpha: 1).setFill()
    tile.fill()
    NSColor(white: dark ? 1 : 0, alpha: 0.1).setStroke()
    tile.stroke()
    icon.draw(in: NSRect(x: 10, y: (bounds.height - 32) / 2, width: 32, height: 32))

    let text = NSAttributedString(
      string: name,
      attributes: [.font: NSFont.systemFont(ofSize: 13, weight: .semibold), .foregroundColor: NSColor.labelColor])

    text.draw(at: NSPoint(x: 52, y: (bounds.height - text.size().height) / 2))
  }

  override func mouseDown(with event: NSEvent) { pressed = event }

  override func mouseDragged(with event: NSEvent) {
    guard let pressed,
      hypot(
        event.locationInWindow.x - pressed.locationInWindow.x, event.locationInWindow.y - pressed.locationInWindow.y)
        >= 3,
      let snapshot = bitmapImageRepForCachingDisplay(in: bounds)
    else { return }

    cacheDisplay(in: bounds, to: snapshot)

    let image = NSImage(size: bounds.size)
    let item = NSDraggingItem(pasteboardWriter: bundle as NSURL)

    image.addRepresentation(snapshot)
    item.setDraggingFrame(bounds, contents: image)

    let session = beginDraggingSession(with: [item], event: pressed, source: self)

    session.animatesToStartingPositionsOnCancelOrFail = true
    session.draggingFormation = .none
    self.pressed = nil
  }

  func draggingSession(
    _ session: NSDraggingSession, sourceOperationMaskFor context: NSDraggingContext
  )
    -> NSDragOperation
  { .copy }
}
