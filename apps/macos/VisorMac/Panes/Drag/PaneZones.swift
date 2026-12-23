import AppKit
import QuartzCore
import SwiftUI
import VisorKit

extension PaneLook {
  static var shade: Color { Palette.bg.mix(with: .black, by: 0.5) }
}

struct PaneZones: View {
  @Environment(PaneStore.self) private var store

  var body: some View {
    let drag = PaneDrag.shared

    if drag.item != nil || drag.lifted != nil {
      GeometryReader { proxy in
        let origin = proxy.frame(in: .global).origin
        let room = PaneArea.room(in: store.area.size)

        PaneZoneRoom()
          .frame(width: room.width, height: room.height)
          .offset(x: store.area.minX - origin.x, y: store.area.minY - origin.y)
      }
    }
  }
}

private struct PaneZoneRoom: View {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var store

  var body: some View {
    let drag = PaneDrag.shared

    ZStack(alignment: .topLeading) {
      let item = drag.item
      let drop = item != nil ? drag.drop : nil
      let pill = item.flatMap { active in drop.map { (text: sentence($0, active), symbol: Self.symbol($0.target)) } }

      PaneZonesOverlay(active: item != nil, drop: drop, pillText: pill?.text, pillSymbol: pill?.symbol)
        .allowsHitTesting(false)
        .accessibilityHidden(true)

      if let lifted = drag.lifted {
        ForEach(places(for: lifted), id: \.origin) { place in
          PaneDropSurface(item: lifted, origin: place.origin)
            .frame(width: place.width, height: place.height)
            .offset(x: place.minX, y: place.minY)
        }
      }
    }
  }

  /// Where a lifted row can land: the whole room, or every pane but the one that takes the drop itself.
  private func places(for item: PaneDragItem) -> [CGRect] {
    guard let home = item.home, store.shown.panes.contains(home) else { return [store.bounds] }

    return PaneDropIndex(workspace: store.shown, bounds: store.bounds).panes.filter { $0.key != home }.map(\.value)
  }

  private static func symbol(_ target: PaneDropTarget) -> String {
    switch target {
    case .onto: "rectangle"
    case .beside(_, let side), .along(let side): side.axis == .row ? "rectangle.split.2x1" : "rectangle.split.1x2"
    }
  }

  private func sentence(_ drop: PaneDrop, _ item: PaneDragItem) -> String {
    switch drop.target {
    case .onto(let pane) where item.pane != nil:
      if let source = item.pane, !store.shown.panes.contains(source), case .empty? = store.models[pane]?.showing {
        return "Drop to show \(item.title) here"
      }

      let name = store.models[pane].map { app.face(of: $0).title } ?? "this pane"

      return "Drop to swap with \(name)"
    case .onto:
      return (drop.full ? "\(PaneLimits.shared.panes) panes is the most. " : "") + "Drop to show \(item.title) here"
    case .beside(let pane, let side):
      let beside = [PaneSide.left: "left of", .right: "right of", .up: "above", .down: "below"][side] ?? ""
      let name = store.models[pane].map { app.face(of: $0).title } ?? "this pane"

      return "Drop to put \(item.title) \(beside) \(name)"
    case .along(let side):
      let edge = [PaneSide.left: "left", .right: "right", .up: "top", .down: "bottom"][side] ?? ""

      return "Drop to put \(item.title) along the \(edge)"
    }
  }
}

// oxlint-disable-next-line visor/comments -- AppKit offers a drag to the last registered subview, and SwiftUI adds an overlay's views first
/// Takes a lifted row's drop from the front of the window. AppKit offers a drag to views in subview order, where
/// SwiftUI puts an overlay behind the pages it covers, so an editor under the drop would take the row as text.
private struct PaneDropSurface: NSViewRepresentable {
  let item: PaneDragItem
  let origin: CGPoint

  func makeNSView(context: Context) -> PaneDropAnchor {
    PaneDropAnchor(surface: PaneDropSurfaceView(item: item, origin: origin))
  }

  func updateNSView(_ anchor: PaneDropAnchor, context: Context) {
    anchor.surface.item = item
    anchor.surface.origin = origin
  }

  static func dismantleNSView(_ anchor: PaneDropAnchor, coordinator: ()) { anchor.surface.removeFromSuperview() }
}

private final class PaneDropAnchor: NSView {
  let surface: PaneDropSurfaceView

  init(surface: PaneDropSurfaceView) {
    self.surface = surface
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override func layout() {
    super.layout()

    guard let front = window?.contentView?.superview else { return }

    surface.frame = front.convert(bounds, from: self)

    if surface.superview !== front { front.addSubview(surface, positioned: .above, relativeTo: nil) }
  }
}

private final class PaneDropSurfaceView: NSView {
  var item: PaneDragItem
  var origin: CGPoint

  init(item: PaneDragItem, origin: CGPoint) {
    self.item = item
    self.origin = origin
    super.init(frame: .zero)
    registerForDraggedTypes([.string])
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override var isFlipped: Bool { true }

  override func draggingEntered(_ sender: any NSDraggingInfo) -> NSDragOperation { hover(sender) }

  override func draggingUpdated(_ sender: any NSDraggingInfo) -> NSDragOperation { hover(sender) }

  override func draggingExited(_ sender: (any NSDraggingInfo)?) { PaneDrag.shared.leave() }

  override func performDragOperation(_ sender: any NSDraggingInfo) -> Bool {
    guard !hover(sender).isEmpty else { return false }

    PaneDrag.shared.release()

    return true
  }

  private func hover(_ sender: any NSDraggingInfo) -> NSDragOperation {
    let point = convert(sender.draggingLocation, from: nil)

    PaneDrag.shared.hover(item, at: CGPoint(x: origin.x + point.x, y: origin.y + point.y))

    return PaneDrag.shared.drop == nil ? [] : .copy
  }
}

private struct PaneZonesOverlay: NSViewRepresentable {
  let active: Bool
  let drop: PaneDrop?
  let pillText: String?
  let pillSymbol: String?

  func makeNSView(context: Context) -> PaneZonesOverlayView {
    let view = PaneZonesOverlayView()

    view.apply(active: active, drop: drop, pillText: pillText, pillSymbol: pillSymbol, animated: false)

    return view
  }

  func updateNSView(_ view: PaneZonesOverlayView, context: Context) {
    view.apply(active: active, drop: drop, pillText: pillText, pillSymbol: pillSymbol, animated: !DeskMotion.still)
  }
}

private final class PaneZonesOverlayView: NSView {
  private let dimmedLayer = CALayer()
  private let litFillLayer = CALayer()
  private let litStrokeLayer = CAShapeLayer()
  private let edgeLayers: [PaneSide: CALayer]
  private let pillView = PaneDropPillView()
  private var lastActive = false
  private var lastDrop: PaneDrop?
  private var lastLitRect: CGRect?

  override init(frame frameRect: NSRect) {
    var edges: [PaneSide: CALayer] = [:]

    for side in PaneSide.allCases {
      let edge = CALayer()

      edge.cornerRadius = 3
      edge.cornerCurve = .continuous
      edge.opacity = 0
      edges[side] = edge
    }

    edgeLayers = edges
    super.init(frame: frameRect)
    wantsLayer = true
    layer?.masksToBounds = false

    dimmedLayer.cornerRadius = PaneLook.radius
    dimmedLayer.cornerCurve = .continuous
    dimmedLayer.opacity = 0
    layer?.addSublayer(dimmedLayer)

    litFillLayer.cornerRadius = PaneLook.radius
    litFillLayer.cornerCurve = .continuous
    litFillLayer.opacity = 0
    layer?.addSublayer(litFillLayer)

    litStrokeLayer.fillColor = nil
    litStrokeLayer.lineWidth = 1.5
    litStrokeLayer.lineDashPattern = [6, 4]
    litStrokeLayer.opacity = 0
    layer?.addSublayer(litStrokeLayer)

    for side in PaneSide.allCases {
      if let edge = edgeLayers[side] { layer?.addSublayer(edge) }
    }

    pillView.layer?.opacity = 0
    addSubview(pillView)
    applyPalette()
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override var isFlipped: Bool { true }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func viewDidChangeEffectiveAppearance() {
    super.viewDidChangeEffectiveAppearance()
    applyPalette()
  }

  override func layout() {
    super.layout()

    if lastActive {
      layoutEdges(active: true, drop: lastDrop, animated: false)

      if let drop = lastDrop { placePill(in: drop.lit, animated: false) }
    }
  }

  private func applyPalette() {
    let accent = NSColor(Palette.accent).cgColor

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    dimmedLayer.backgroundColor = NSColor(PaneLook.shade.opacity(0.35)).cgColor
    litFillLayer.backgroundColor = NSColor(Palette.accent.opacity(0.13)).cgColor
    litStrokeLayer.strokeColor = accent

    for side in PaneSide.allCases { edgeLayers[side]?.backgroundColor = accent }

    CATransaction.commit()
    pillView.applyPalette()
  }

  func apply(active: Bool, drop: PaneDrop?, pillText: String?, pillSymbol: String?, animated: Bool) {
    let wasActive = lastActive
    let hadDrop = lastDrop != nil
    let animateMove = animated && active && hadDrop && drop != nil

    if active && !wasActive { applyPalette() }

    lastActive = active
    lastDrop = active ? drop : nil

    CATransaction.begin()
    CATransaction.setDisableActions(!animateMove && !(animated && wasActive != active))
    CATransaction.setAnimationDuration(wasActive != active && !animateMove ? DeskMotion.fast : DeskMotion.base)
    CATransaction.setAnimationTimingFunction(DeskMotion.easeOutTiming)

    if active, let dimmed = drop?.dimmed {
      dimmedLayer.frame = dimmed
      dimmedLayer.opacity = 1
    } else {
      dimmedLayer.opacity = 0
    }

    if active, let drop {
      let inset = drop.lit.insetBy(dx: 0.75, dy: 0.75)
      let radius = max(0, PaneLook.radius - 0.75)
      let nextPath = CGPath(roundedRect: inset, cornerWidth: radius, cornerHeight: radius, transform: nil)

      litFillLayer.frame = drop.lit
      litFillLayer.opacity = 1
      litStrokeLayer.frame = bounds
      litStrokeLayer.opacity = 1

      if animateMove, let previous = litStrokeLayer.presentation()?.path ?? litStrokeLayer.path,
        lastLitRect != drop.lit
      {
        let morph = CABasicAnimation(keyPath: "path")

        morph.fromValue = previous
        morph.toValue = nextPath
        morph.duration = DeskMotion.base
        morph.timingFunction = DeskMotion.easeOutTiming
        litStrokeLayer.add(morph, forKey: "path")
      }

      litStrokeLayer.path = nextPath
      lastLitRect = drop.lit
    } else {
      litFillLayer.opacity = 0
      litStrokeLayer.opacity = 0
      lastLitRect = nil
    }

    CATransaction.commit()

    layoutEdges(active: active, drop: active ? drop : nil, animated: animated)

    if active, let drop, let pillText, let pillSymbol {
      pillView.configure(text: pillText, symbol: pillSymbol, maxWidth: max(drop.lit.width - 24, 48))
      placePill(in: drop.lit, animated: animateMove)
      CATransaction.begin()
      CATransaction.setDisableActions(!animated)
      CATransaction.setAnimationDuration(DeskMotion.fast)
      pillView.layer?.opacity = 1
      CATransaction.commit()
    } else {
      CATransaction.begin()
      CATransaction.setDisableActions(!animated)
      CATransaction.setAnimationDuration(DeskMotion.fast)
      pillView.layer?.opacity = 0
      CATransaction.commit()
    }
  }

  private func placePill(in lit: CGRect, animated: Bool) {
    let size = pillView.pillSize
    let x = (lit.midX - size.width / 2).rounded()
    let y = (lit.midY - size.height / 2).rounded()
    let nextTransform = CATransform3DMakeTranslation(x, y, 0)

    if pillView.bounds.size != size {
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      pillView.layer?.transform = CATransform3DIdentity
      pillView.frame = CGRect(origin: .zero, size: size)
      pillView.layer?.transform = nextTransform
      CATransaction.commit()
    } else if animated, let layer = pillView.layer {
      let current = layer.presentation()?.transform ?? layer.transform
      let slide = CABasicAnimation(keyPath: "transform")

      slide.fromValue = NSValue(caTransform3D: current)
      slide.toValue = NSValue(caTransform3D: nextTransform)
      slide.duration = DeskMotion.base
      slide.timingFunction = DeskMotion.easeOutTiming
      layer.add(slide, forKey: "transform")
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      layer.transform = nextTransform
      CATransaction.commit()
    } else {
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      pillView.layer?.transform = nextTransform
      CATransaction.commit()
    }
  }

  private func layoutEdges(active: Bool, drop: PaneDrop?, animated: Bool) {
    CATransaction.begin()
    CATransaction.setDisableActions(!animated)
    CATransaction.setAnimationDuration(active ? DeskMotion.base : DeskMotion.fast)
    CATransaction.setAnimationTimingFunction(DeskMotion.easeOutTiming)

    for side in PaneSide.allCases {
      guard let edge = edgeLayers[side] else { continue }

      edge.frame = Self.band(side, in: bounds.size)
      edge.opacity = active ? (drop?.target == .along(side) ? 1 : 0.33) : 0
    }

    CATransaction.commit()
  }

  private static func band(_ side: PaneSide, in room: CGSize) -> CGRect {
    switch side {
    case .left: CGRect(x: -2, y: room.height * 0.2, width: 6, height: room.height * 0.6)
    case .right: CGRect(x: room.width - 4, y: room.height * 0.2, width: 6, height: room.height * 0.6)
    case .up: CGRect(x: room.width * 0.3, y: -2, width: room.width * 0.4, height: 6)
    case .down: CGRect(x: room.width * 0.3, y: room.height - 4, width: room.width * 0.4, height: 6)
    }
  }
}

private final class PaneDropPillView: NSView {
  private static let padX: CGFloat = 14
  private static let padY: CGFloat = 8
  private static let gap: CGFloat = 8
  private static let iconBox: CGFloat = 18

  private let iconView = NSImageView()
  private let label = NSTextField(labelWithString: "")
  private var lastSymbol: String?
  private var lastText: String?
  private var lastMaxWidth: CGFloat = 0
  private(set) var pillSize = CGSize(width: 80, height: 34)

  override init(frame frameRect: NSRect) {
    super.init(frame: frameRect)
    wantsLayer = true
    layer?.borderWidth = 1

    iconView.imageScaling = .scaleProportionallyDown
    addSubview(iconView)

    label.font = NSFont.systemFont(ofSize: 13, weight: .medium)
    label.lineBreakMode = .byTruncatingMiddle
    label.maximumNumberOfLines = 1
    label.usesSingleLineMode = true
    addSubview(label)

    applyPalette()
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override var isFlipped: Bool { true }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  func applyPalette() {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    layer?.backgroundColor = NSColor(PaneLook.shade.opacity(0.85)).cgColor
    layer?.borderColor = NSColor(Palette.accent.opacity(0.53)).cgColor
    iconView.contentTintColor = NSColor(Palette.accent)
    label.textColor = NSColor(Palette.text)
    CATransaction.commit()
  }

  func configure(text: String, symbol: String, maxWidth: CGFloat) {
    let clampedMax = max(maxWidth, Self.padX * 2 + Self.iconBox + Self.gap + 24)

    if lastSymbol != symbol {
      lastSymbol = symbol

      let config = NSImage.SymbolConfiguration(pointSize: 14, weight: .semibold)

      iconView.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)?.withSymbolConfiguration(config)
    }

    if lastText == text, abs(lastMaxWidth - clampedMax) < 1 { return }

    lastText = text
    lastMaxWidth = clampedMax
    label.stringValue = text

    let availableText = max(16, clampedMax - Self.padX * 2 - Self.iconBox - Self.gap)
    let fit = label.sizeThatFits(CGSize(width: 10000, height: 24))
    let textW = min(ceil(fit.width), availableText)
    let textH = ceil(fit.height)
    let width = Self.padX * 2 + Self.iconBox + Self.gap + textW
    let height = max(textH + Self.padY * 2, 34)

    pillSize = CGSize(width: width, height: height)
    layer?.cornerRadius = height / 2
    iconView.frame = CGRect(
      x: Self.padX, y: ((height - Self.iconBox) / 2).rounded(), width: Self.iconBox, height: Self.iconBox)
    label.frame = CGRect(
      x: Self.padX + Self.iconBox + Self.gap, y: ((height - textH) / 2).rounded(), width: textW, height: textH)
  }
}

extension View {
  func paneDragSource(_ place: Place, leaving reorder: Reorder) -> some View {
    modifier(PaneDragSource(place: place, reorder: reorder))
  }

  func paneDragMark(_ place: Place) -> some View {
    overlay {
      if PaneDrag.shared.item?.place == place {
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)

        shape.fill(Palette.accent.opacity(0.2))
          .overlay { shape.strokeBorder(Palette.accent, style: StrokeStyle(lineWidth: 1.5, dash: [4, 3])) }
          // oxlint-disable-next-line visor/comments -- the rail tile's button style sets its own icon colour
          // The tile's button style colours its icon, so the lifted place's icon is drawn again here in the accent.
          .overlay {
            Group {
              if let mark = place.mark {
                mark.image.renderingMode(.template).resizable().scaledToFit().frame(width: 18, height: 18)
              } else {
                Image(systemName: place.symbol).font(.system(size: 17))
              }
            }
            .foregroundStyle(Palette.accent)
          }
          .allowsHitTesting(false)
          .accessibilityHidden(true)
      }
    }
  }
}

private struct PaneDragSource: ViewModifier {
  private static let handoff = 12.0

  let place: Place
  let reorder: Reorder
  @State private var frame = CGRect.zero
  @GestureState private var dragging = false

  func body(content: Content) -> some View {
    let drag = PaneDrag.shared
    let edge = frame.midX + PlaceRail.width / 2

    content
      .onGeometryChange(for: CGRect.self) {
        $0.frame(in: .global)
      } action: {
        frame = $0
      }
      .simultaneousGesture(
        DragGesture(minimumDistance: 6, coordinateSpace: .global)
          .updating($dragging) { _, state, _ in state = true }
          .onChanged { value in
            let held = drag.item?.place == place

            if value.location.x <= edge {
              if held { drag.retreat() }

              return
            }

            guard held || value.location.x > edge + Self.handoff else { return }

            reorder.release()
            drag.track(
              PaneDragItem(place: place), at: value.location, from: CGPoint(x: frame.midX, y: frame.midY))
          }
          .onEnded { _ in
            if drag.item?.place == place || drag.isCancelled { drag.release() }
          }
      )
      .onChange(of: dragging) {
        if !dragging, drag.item?.place == place || drag.isCancelled { drag.abort() }
      }
  }
}
