import AppKit
import QuartzCore
import SwiftUI
import VisorKit

struct PaneChip: View {
  let item: PaneDragItem
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)

    HStack(spacing: 8) {
      PaneIcon(image: item.icon, size: 16).foregroundStyle(Palette.accent).frame(width: 16, height: 16)

      Text(item.title).font(.system(size: 13, weight: .semibold)).foregroundStyle(Palette.text)
    }
    .lineLimit(1)
    .padding(.vertical, 8)
    .padding(.leading, 10)
    .padding(.trailing, 12)
    .frame(maxWidth: 260)
    .background(Palette.panel.opacity(0.95), in: shape)
    .overlay { shape.strokeBorder(Palette.text.opacity(0.14)) }
    .rotationEffect(.degrees(still ? 0 : -2))
    .scaleEffect(still ? 1 : 1.03)
    .fixedSize()
    .accessibilityHidden(true)
  }
}

struct PaneChipLayer: View {
  fileprivate static let hold = CGSize(width: 24, height: -4)
  fileprivate static let margin = 14.0

  var body: some View {
    let drag = PaneDrag.shared

    GeometryReader { proxy in
      let origin = proxy.frame(in: .global).origin

      PaneChipTracker(item: drag.hasPointer ? drag.item : nil, settling: drag.settling, origin: origin)
        .frame(width: proxy.size.width, height: proxy.size.height)
    }
    .allowsHitTesting(false)
  }

  fileprivate static func clamped(_ pointer: CGPoint, origin: CGPoint, chipSize: CGSize, in bounds: CGSize) -> CGPoint {
    let minX = chipSize.width + margin
    let maxX = max(minX, bounds.width - margin)
    let halfY = chipSize.height / 2 + margin
    let maxY = max(halfY, bounds.height - halfY)

    return CGPoint(
      x: min(max(pointer.x - origin.x + hold.width, minX), maxX),
      y: min(max(pointer.y - origin.y + hold.height, halfY), maxY))
  }
}

private struct PaneChipTracker: NSViewRepresentable {
  let item: PaneDragItem?
  let settling: PaneDrag.Settling?
  let origin: CGPoint

  func makeNSView(context: Context) -> PaneChipTrackView {
    let view = PaneChipTrackView()

    view.show(item: item, settling: settling, origin: origin)

    return view
  }

  func updateNSView(_ view: PaneChipTrackView, context: Context) {
    view.show(item: item, settling: settling, origin: origin)
  }
}

private final class PaneChipTrackView: NSView {
  private var shown: PaneDragItem?
  private var settlingID: UUID?
  private var origin = CGPoint.zero
  private let chipContainer = NSView()
  private var chip: NSHostingView<PaneChip>?
  private var chipSize = CGSize(width: 110, height: 34)
  private var placedAt: CGPoint?

  override init(frame frameRect: NSRect) {
    super.init(frame: frameRect)
    wantsLayer = true
    chipContainer.wantsLayer = true
    chipContainer.isHidden = true
    addSubview(chipContainer)
    PaneDrag.shared.onPointerMove = { [weak self] pointer in self?.place(pointer) }
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  isolated deinit { PaneDrag.shared.onPointerMove = nil }

  override var isFlipped: Bool { true }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewWillMove(toWindow next: NSWindow?) {
    super.viewWillMove(toWindow: next)

    guard next == nil else { return }

    PaneDrag.shared.onPointerMove = nil
    PaneDrag.shared.settled(settlingID)
  }

  override func layout() {
    super.layout()

    if settlingID == nil {
      placedAt = nil
      place(PaneDrag.shared.pointer)
    }
  }

  func show(item: PaneDragItem?, settling: PaneDrag.Settling?, origin: CGPoint) {
    self.origin = origin
    PaneDrag.shared.onPointerMove = { [weak self] pointer in self?.place(pointer) }

    if let item {
      if settlingID != nil {
        settlingID = nil
        chipContainer.layer?.removeAnimation(forKey: "settle")
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        chipContainer.layer?.opacity = 1
        CATransaction.commit()
      }

      prepareHost(for: item)
      place(PaneDrag.shared.pointer)

      return
    }

    if let settling {
      guard settlingID != settling.id else { return }

      settlingID = settling.id
      prepareHost(for: settling.item)
      animateSettle(settling)

      return
    }

    settlingID = nil
    chipContainer.layer?.removeAnimation(forKey: "settle")
    chipContainer.isHidden = true
    placedAt = nil
  }

  private func prepareHost(for item: PaneDragItem) {
    guard shown != item || chip == nil else { return }

    shown = item

    let host: NSHostingView<PaneChip>

    if let existing = chip {
      existing.rootView = PaneChip(item: item)
      host = existing
    } else {
      let created = NSHostingView(rootView: PaneChip(item: item))

      created.wantsLayer = true
      created.sizingOptions = []
      created.safeAreaRegions = []
      created.sceneBridgingOptions = []
      chipContainer.addSubview(created)
      chip = created
      host = created
    }

    let fitting = host.fittingSize

    chipSize = CGSize(width: max(fitting.width, 40), height: max(fitting.height, 28))
    host.frame = CGRect(origin: .zero, size: chipSize)
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    chipContainer.layer?.transform = CATransform3DIdentity
    chipContainer.frame = CGRect(origin: .zero, size: chipSize)
    CATransaction.commit()
    placedAt = nil
  }

  private func place(_ pointer: CGPoint?) {
    guard settlingID == nil, let item = PaneDrag.shared.item, shown == item, chip != nil, let pointer, !bounds.isEmpty
    else {
      if settlingID == nil { chipContainer.isHidden = true }

      return
    }

    let at = PaneChipLayer.clamped(pointer, origin: origin, chipSize: chipSize, in: bounds.size)
    let translation = CGPoint(x: at.x - chipSize.width, y: at.y - chipSize.height / 2)

    guard placedAt != translation || chipContainer.isHidden else { return }

    placedAt = translation
    chipContainer.isHidden = false
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    chipContainer.layer?.opacity = 1
    chipContainer.layer?.transform = CATransform3DMakeTranslation(translation.x, translation.y, 0)
    CATransaction.commit()
  }

  private func animateSettle(_ settling: PaneDrag.Settling) {
    let settled = { DispatchQueue.main.async { PaneDrag.shared.settled(settling.id) } }

    guard !bounds.isEmpty, let layer = chipContainer.layer else {
      chipContainer.isHidden = true

      return settled()
    }

    let still = DeskMotion.still
    let startPoint = PaneChipLayer.clamped(settling.from, origin: origin, chipSize: chipSize, in: bounds.size)
    let endPoint =
      still
      ? startPoint : PaneChipLayer.clamped(settling.to, origin: origin, chipSize: chipSize, in: bounds.size)
    let fromTransform = CATransform3DMakeTranslation(
      startPoint.x - chipSize.width, startPoint.y - chipSize.height / 2, 0)
    let endScale: CGFloat = still ? 1 : (settling.dropped ? 1.18 : 0.92)
    let toTransform = CATransform3DScale(
      CATransform3DMakeTranslation(endPoint.x - chipSize.width, endPoint.y - chipSize.height / 2, 0),
      endScale, endScale, 1)
    let duration = still ? DeskMotion.fast : (settling.dropped ? DeskMotion.panelDuration : DeskMotion.slow)

    chipContainer.isHidden = false
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    layer.removeAnimation(forKey: "settle")
    layer.transform = toTransform
    layer.opacity = 0
    CATransaction.commit()

    let move = CABasicAnimation(keyPath: "transform")

    move.fromValue = NSValue(caTransform3D: fromTransform)
    move.toValue = NSValue(caTransform3D: toTransform)

    let fade = CABasicAnimation(keyPath: "opacity")

    fade.fromValue = Float(1)
    fade.toValue = Float(0)

    let group = CAAnimationGroup()

    group.animations = [move, fade]
    group.duration = duration
    group.timingFunction = DeskMotion.easeOutTiming

    CATransaction.begin()
    CATransaction.setCompletionBlock(settled)
    layer.add(group, forKey: "settle")
    CATransaction.commit()
  }
}
