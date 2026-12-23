import AppKit
import Foundation
import Observation
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- NSSplitView autosaves widths keyed on view types
/// Each column is held at exactly its width, so AppKit's own split view memory, which it keys on the window's
/// view types, never sizes it.
@Observable
final class DrawerWidths {
  static let shared = DrawerWidths()

  @Observable
  final class Drawer {
    let limits: SidebarLimits.Side
    private(set) var opening: Double
    private(set) var isDragging = false
    @ObservationIgnored private let key: String
    @ObservationIgnored private var dragStart: Double?
    @ObservationIgnored fileprivate var onChange: (() -> Void)?

    fileprivate var dragging: Bool { isDragging }

    fileprivate init(_ key: String, _ limits: SidebarLimits.Side) {
      let saved = UserDefaults.standard.object(forKey: key) == nil ? nil : UserDefaults.standard.double(forKey: key)

      self.key = key
      self.limits = limits
      opening = limits.clamp(saved ?? limits.default)
    }

    fileprivate func drag(from shown: Double, by distance: Double) {
      let start = dragStart ?? shown

      if !isDragging { isDragging = true }
      dragStart = start
      opening = limits.clamp((start + distance).rounded())
      onChange?()
    }

    fileprivate func endDrag() {
      isDragging = false
      dragStart = nil
      save()
    }

    fileprivate func set(_ next: Double) {
      opening = limits.clamp(next)
      onChange?()
      save()
    }

    fileprivate func shown(in space: Double, keeping room: Double) -> Double {
      max(limits.min, min(opening, space - room))
    }

    private func save() { UserDefaults.standard.set(opening, forKey: key) }
  }

  let navigation = Drawer("navigationWidth", SidebarLimits.shared.navigation)
  let details = Drawer("detailsWidth", SidebarLimits.shared.details)
  let page = Drawer("pageDrawerWidth", SidebarLimits.Side(min: 480, max: 1000, default: 640))
  let slide = SidebarSlide(open: true)
  let slideState = DrawerSlideState()
  @ObservationIgnored private(set) var slideHeldUntil: CFTimeInterval = 0
  private(set) var navigationShown: Double
  private(set) var detailsShown: Double
  var window = Double.infinity {
    didSet { if oldValue != window { recompute() } }
  }
  private var folded: Double? {
    didSet { if oldValue != folded { recompute() } }
  }
  // oxlint-disable-next-line visor/comments -- SwiftUI can show a new view before the old one disappears
  /// A count, since one page's drawer can appear before the page it replaces lets go of its own.
  fileprivate var openDetails = 0 {
    didSet { if oldValue != openDetails { recompute() } }
  }

  var detailsTaken: Double { openDetails > 0 ? detailsShown : 0 }

  var leastWindow: Double { navigation.limits.min + details.limits.min + DesktopLayout.shared.conversationRoom }

  func holdSlide(for duration: Double = DeskMotion.drawerDuration + 0.04) {
    guard !DeskMotion.still else { return }

    slideHeldUntil = max(slideHeldUntil, CACurrentMediaTime() + duration)
  }

  private init() {
    navigationShown = navigation.opening
    detailsShown = details.opening
    navigation.onChange = { [weak self] in self?.recompute() }
    details.onChange = { [weak self] in self?.recompute() }
    slide.fold = { [weak self] in self?.folded = $0 }
    recompute()
  }

  private func recompute() {
    let nav: Double
    let det: Double

    if openDetails == 0 {
      nav = navigation.shown(in: window, keeping: DesktopLayout.shared.mainRoom)
      det = details.opening
    } else {
      let over = max(
        (folded ?? navigation.opening) + details.opening + DesktopLayout.shared.conversationRoom - window, 0)
      det = max(details.limits.min, details.opening - over)
      nav = max(navigation.limits.min, navigation.opening - (over - (details.opening - det)))
    }

    if nav != navigationShown { navigationShown = nav }
    if det != detailsShown { detailsShown = det }
  }
}

extension View {
  func navigationDrawer() -> some View { modifier(NavigationDrawer()) }

  func slidingDetailsDrawer<DrawerContent: View>(
    isPresented: Bool, covering: Bool = false, @ViewBuilder content: @escaping () -> DrawerContent
  ) -> some View {
    modifier(SlidingDetailsDrawer(isPresented: isPresented, covering: covering, drawerContent: content))
  }
}

private struct NavigationDrawer: ViewModifier {
  @Environment(DrawerWidths.self) private var drawers
  @Environment(\.accessibilityReduceMotion) private var still

  func body(content: Content) -> some View {
    let shown = drawers.navigationShown
    let slide = drawers.slide
    let open = Keyboard.shared.sidebarShown
    let focusing = Keyboard.shared.focusing

    content
      .navigationSplitViewColumnWidth(slide.columnOpen ? shown : SidebarPanel.railColumn)
      .background { SidebarSlideAnchor(slide: slide) }
      .onAppear {
        slide.sync(open: open, openWidth: shown)
        slide.clearSplitAutosave()
        DispatchQueue.main.async { slide.clearSplitAutosave() }
      }
      .onChange(of: shown) { _, next in slide.follow(openWidth: next) }
      .onChange(of: open) { _, next in
        slide.clearSplitAutosave()
        slide.move(open: next, openWidth: drawers.navigationShown, still: still || Keyboard.shared.focusing)
      }
      .onChange(of: focusing) { _, next in
        if next || slide.isMoving {
          slide.sync(open: Keyboard.shared.sidebarShown, openWidth: drawers.navigationShown)
        }
      }
  }
}

private struct SlidingDetailsDrawer<DrawerContent: View>: ViewModifier {
  let isPresented: Bool
  let covering: Bool
  let drawerContent: () -> DrawerContent
  @Environment(DrawerWidths.self) private var drawers
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var mounted: Bool
  @State private var reserved: Bool
  @State private var slideOpen: Bool
  @State private var sliding = false
  @State private var countedOpen = false
  @State private var gateActive = false

  init(isPresented: Bool, covering: Bool, @ViewBuilder drawerContent: @escaping () -> DrawerContent) {
    self.isPresented = isPresented
    self.covering = covering
    self.drawerContent = drawerContent
    _mounted = State(initialValue: isPresented)
    _reserved = State(initialValue: isPresented)
    _slideOpen = State(initialValue: isPresented)
  }

  func body(content: Content) -> some View {
    let shown = drawers.detailsShown
    let drawer = drawers.details

    content
      .padding(.trailing, reserved && !covering ? shown : 0)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .overlay(alignment: .trailing) {
        if mounted {
          LayerSlide(
            width: shown,
            offsetX: still ? 0 : (slideOpen ? 0 : shown),
            opacity: still ? (slideOpen ? 1 : 0) : 1,
            animated: !still,
            interactive: slideOpen,
            syncContent: isPresented && !sliding && !drawer.dragging,
            onSettled: { open in
              guard open == isPresented else { return }

              sliding = false
              endGate()
              setReserved(open)
            }
          ) {
            drawerContent()
              .padding(.top, Space.sm)
              .frame(maxWidth: .infinity, maxHeight: .infinity)
              .inspectorSurface()
          }
          .frame(width: shown)
          .frame(maxHeight: .infinity)
          .overlay(alignment: .leading) {
            if isPresented, !sliding {
              DrawerHandle(drawer: drawer, shown: shown, edge: .leading)
                .padding(.leading, Space.floatInset - DrawerHandle.width / 2)
            }
          }
          .background {
            if isPresented { Color.clear.vimArea(.inspector) }
          }
          .allowsHitTesting(isPresented)
          .accessibilityHidden(!isPresented)
          .onAppear {
            if isPresented, !slideOpen { animateIn() }
          }
        }
      }
      .onAppear {
        mounted = mounted || isPresented
        slideOpen = isPresented
        setReserved(isPresented)
        sliding = false
        endGate()
        syncOpenCount(isPresented)
      }
      .onDisappear {
        sliding = false
        endGate()
        slideOpen = isPresented
        setReserved(isPresented)
        syncOpenCount(false)
      }
      .onChange(of: isPresented) { _, next in
        syncOpenCount(next)
        drawers.holdSlide()

        if next {
          if !mounted {
            mounted = true
          } else {
            animateIn()
          }
        } else {
          animateOut()
        }
      }
  }

  private func syncOpenCount(_ open: Bool) {
    if open, !countedOpen {
      drawers.openDetails += 1
      countedOpen = true
    } else if !open, countedOpen {
      drawers.openDetails -= 1
      countedOpen = false
    }
  }

  private func beginGate() {
    guard !gateActive else { return }

    gateActive = true
    drawers.slideState.begin()
  }

  private func endGate() {
    guard gateActive else { return }

    gateActive = false
    drawers.slideState.end()
  }

  private func animateIn() {
    if still {
      sliding = false
      endGate()
      setReserved(true)
      slideOpen = true
      return
    }

    beginGate()
    sliding = true
    slideOpen = true
  }

  private func animateOut() {
    if still {
      sliding = false
      endGate()
      setReserved(false)
      slideOpen = false
      return
    }

    beginGate()
    sliding = true
    setReserved(false)
    slideOpen = false
  }

  private func setReserved(_ next: Bool) {
    guard reserved != next else { return }

    var transaction = Transaction(animation: nil)
    transaction.disablesAnimations = true
    withTransaction(transaction) { reserved = next }
  }
}

#if DEBUG
  extension DrawerWidths.Drawer {
    // oxlint-disable-next-line visor/comments -- called by the bench scripted drag
    /// The bench's scripted drag of the handle, `distance` from where it took hold.
    func benchDrag(from shown: Double, by distance: Double) { drag(from: shown, by: distance) }

    func benchEndDrag() { endDrag() }
  }
#endif

struct DrawerHandle: View {
  static let width: CGFloat = 12
  let drawer: DrawerWidths.Drawer
  let shown: Double
  let edge: HorizontalEdge

  var body: some View {
    DrawerHandleHost(
      edge: edge,
      dragging: drawer.isDragging,
      onDrag: { drawer.drag(from: shown, by: $0) },
      onEnd: { drawer.endDrag() },
      onReset: { drawer.set(drawer.limits.default) }
    )
    .frame(width: Self.width)
    .ignoresSafeArea()
    .accessibilityElement()
    .accessibilityLabel("Width")
    .accessibilityValue("\(Int(shown)) points")
    .accessibilityAdjustableAction { direction in
      drawer.set(shown + (direction == .increment ? 20 : -20))
    }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI overlays over NSViewRepresentable can lose drag events and resize cursors
/// AppKit-backed resize handle so dragging and column-resize cursors work reliably over hosted AppKit views.
private struct DrawerHandleHost: NSViewRepresentable {
  let edge: HorizontalEdge
  let dragging: Bool
  let onDrag: (Double) -> Void
  let onEnd: () -> Void
  let onReset: () -> Void

  func makeNSView(context: Context) -> DrawerHandleNSView {
    DrawerHandleNSView(edge: edge, onDrag: onDrag, onEnd: onEnd, onReset: onReset)
  }

  func updateNSView(_ view: DrawerHandleNSView, context: Context) {
    view.edge = edge
    view.dragging = dragging
    view.onDrag = onDrag
    view.onEnd = onEnd
    view.onReset = onReset
  }
}

private final class DrawerHandleNSView: NSView {
  var edge: HorizontalEdge
  // oxlint-disable-next-line visor/comments -- AppKit works out where a movable window can be dragged after every layout
  /// AppKit works out again where a window can be dragged from after every layout, unless it can't be dragged.
  var dragging = false {
    didSet { if oldValue != dragging { window?.isMovable = !dragging } }
  }
  var onDrag: (Double) -> Void
  var onEnd: () -> Void
  var onReset: () -> Void
  private var dragOriginX: CGFloat?

  init(
    edge: HorizontalEdge, onDrag: @escaping (Double) -> Void, onEnd: @escaping () -> Void,
    onReset: @escaping () -> Void
  ) {
    self.edge = edge
    self.onDrag = onDrag
    self.onEnd = onEnd
    self.onReset = onReset
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError() }

  override func viewWillMove(toWindow next: NSWindow?) {
    super.viewWillMove(toWindow: next)
    dragging = false
  }

  override func resetCursorRects() {
    addCursorRect(bounds, cursor: .resizeLeftRight)
  }

  override func mouseDown(with event: NSEvent) {
    if event.clickCount == 2 {
      onReset()
      return
    }

    dragOriginX = NSEvent.mouseLocation.x
  }

  override func mouseDragged(with event: NSEvent) {
    guard let origin = dragOriginX else { return }

    let delta = Double(NSEvent.mouseLocation.x - origin)
    onDrag(edge == .trailing ? delta : -delta)
  }

  override func mouseUp(with event: NSEvent) {
    guard dragOriginX != nil else { return }

    dragOriginX = nil
    onEnd()
  }
}
