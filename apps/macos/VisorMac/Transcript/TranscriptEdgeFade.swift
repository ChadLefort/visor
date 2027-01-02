import AppKit

// oxlint-disable-next-line visor/comments -- the macOS toolbar does not fade AppKit scroll views
final class TranscriptEdgeFade {
  let layer = CAGradientLayer()
  private var last: [CGFloat]?

  init() {
    layer.colors = [NSColor.clear.cgColor, NSColor.black.cgColor, NSColor.black.cgColor, NSColor.clear.cgColor]
  }

  func update(
    _ view: NSView, top topFade: CGFloat, bottom bottomFade: CGFloat,
    insets: (top: CGFloat, bottom: CGFloat) = (0, 0)
  ) {
    let height = view.bounds.height

    guard height > 0 else { return }

    let current = [view.bounds.width, height, topFade, bottomFade, insets.top, insets.bottom]

    guard current != last else { return }

    last = current

    // oxlint-disable-next-line visor/comments -- Core Animation unit coordinates in unflipped views
    let top: CGFloat = view.isFlipped ? 0 : 1

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    layer.frame = view.bounds
    layer.startPoint = CGPoint(x: 0.5, y: top)
    layer.endPoint = CGPoint(x: 0.5, y: 1 - top)
    layer.colors = [
      (topFade > 0 || insets.top > 0 ? NSColor.clear : NSColor.black).cgColor,
      NSColor.black.cgColor,
      NSColor.black.cgColor,
      (bottomFade > 0 || insets.bottom > 0 ? NSColor.clear : NSColor.black).cgColor,
    ]
    let shown = max(insets.top + topFade, height - insets.bottom)
    let stops = [insets.top, insets.top + topFade, max(shown - bottomFade, insets.top + topFade), shown]

    layer.locations = stops.map { NSNumber(value: min(max($0, 0), height) / height) }
    CATransaction.commit()
  }

  func slideBottom(by distance: CGFloat) {
    guard let stops = layer.locations, stops.count == 4, layer.bounds.height > 0 else { return }

    let away = distance / layer.bounds.height
    let from = stops.enumerated().map { $0.offset < 2 ? $0.element : NSNumber(value: $0.element.doubleValue + away) }

    layer.slide("locations", from: from, to: stops, key: "rise")
  }
}
