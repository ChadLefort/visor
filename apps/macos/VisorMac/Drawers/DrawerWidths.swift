import AppKit
import Foundation
import Observation
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- NSSplitView autosaves widths keyed on the window's view types, so each column is held at exactly its width and that never sizes it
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

    fileprivate init(_ key: String, _ limits: SidebarLimits.Side) {
      let saved = UserDefaults.standard.object(forKey: key) == nil ? nil : UserDefaults.standard.double(forKey: key)

      self.key = key
      self.limits = limits
      opening = limits.clamp(saved ?? limits.default)
    }

    func drag(from shown: Double, by distance: Double) {
      let start = dragStart ?? shown

      if !isDragging { isDragging = true }
      dragStart = start
      opening = limits.clamp((start + distance).rounded())
      onChange?()
    }

    func endDrag() {
      isDragging = false
      dragStart = nil
      save()
    }

    fileprivate func set(_ next: Double) {
      opening = limits.clamp(next.rounded())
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
  @ObservationIgnored private var saving: Task<Void, Never>?
  @ObservationIgnored private var unsaved = 0
  @ObservationIgnored private(set) var slideHeldUntil: CFTimeInterval = 0
  private(set) var navigationShown: Double
  private(set) var detailsShown: Double
  // oxlint-disable-next-line visor/comments -- how far the sidebar and details push the page off the window's middle, each kept while the other is on screen
  @ObservationIgnored private var pageShift = (outside: 0.0, focused: 0.0)
  var window = Double.infinity {
    didSet { if oldValue != window { recompute() } }
  }
  private var folded: Double? {
    didSet { if oldValue != folded { recompute() } }
  }
  // oxlint-disable-next-line visor/comments -- a count, since SwiftUI can show a page's drawer before the page it replaces lets go of its own
  fileprivate var openDetails = 0 {
    didSet { if oldValue != openDetails { recompute() } }
  }

  var detailsTaken: Double { openDetails > 0 ? detailsShown : 0 }

  var talkTaken: CGFloat = 0

  var leastWindow: Double { navigation.limits.min + details.limits.min + DesktopLayout.shared.conversationRoom }

  func holdSlide(for duration: Double = DeskMotion.drawerDuration + 0.04) {
    guard !DeskMotion.still else { return }

    slideHeldUntil = max(slideHeldUntil, CACurrentMediaTime() + duration)
  }

  func take(_ widths: SidebarWidths?) {
    guard let widths, unsaved == 0 else { return }

    if !navigation.isDragging { navigation.set(Double(widths.navigation)) }
    if !details.isDragging { details.set(Double(widths.details)) }
  }

  fileprivate func save(_ drawer: Drawer, in app: AppModel) {
    guard drawer !== page else { return }

    let widths = SidebarWidths(navigation: Int(navigation.opening), details: Int(details.opening))
    let before = saving

    unsaved += 1
    saving = Task {
      await before?.value
      await app.attempt("Couldn't save the sidebar width") {
        try await $0.saveAppearance("sidebarWidths", .encoding(widths))
      }
      unsaved -= 1
      if unsaved == 0 { await app.live.refresh() }
    }
  }

  private init() {
    navigationShown = navigation.opening
    detailsShown = details.opening
    navigation.onChange = { [weak self] in self?.recompute() }
    details.onChange = { [weak self] in self?.recompute() }
    slide.fold = { [weak self] in self?.folded = $0 }
    recompute()
  }

  fileprivate func focusTravel(_ on: Bool) -> Double {
    on ? pageShift.outside - pageShift.focused : pageShift.focused - pageShift.outside
  }

  fileprivate func recompute() {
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

    if Keyboard.shared.focusing {
      pageShift.focused = -detailsTaken / 2
    } else {
      pageShift.outside = ((folded ?? nav) - detailsTaken) / 2
    }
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
      .navigationSplitViewColumnWidth(focusing ? 0 : slide.columnOpen ? shown : SidebarPanel.railColumn)
      .background { SidebarSlideAnchor(slide: slide) }
      .onAppear {
        slide.focus(focusing, open: open, openWidth: shown, still: true, travel: { 0 })
        slide.clearSplitAutosave()
        DispatchQueue.main.async { slide.clearSplitAutosave() }
      }
      .onChange(of: shown) { _, next in slide.follow(openWidth: next) }
      .onChange(of: open) { _, next in
        slide.clearSplitAutosave()
        slide.move(open: next, openWidth: drawers.navigationShown, still: still || Keyboard.shared.focusing)
      }
      .onChange(of: focusing) { _, next in
        drawers.recompute()
        slide.focus(
          next, open: Keyboard.shared.sidebarShown, openWidth: drawers.navigationShown, still: still,
          travel: { drawers.focusTravel(next) })
      }
  }
}

private struct SlidingDetailsDrawer<DrawerContent: View>: ViewModifier {
  private struct Shown: Equatable {
    let open: Bool
    let focusing: Bool
  }

  let isPresented: Bool
  let covering: Bool
  let drawerContent: () -> DrawerContent
  @Environment(DrawerWidths.self) private var drawers
  @Environment(Keyboard.self) private var keyboard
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
            syncContent: isPresented && !sliding && !drawer.isDragging,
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
      .onChange(of: Shown(open: isPresented, focusing: keyboard.focusing)) { last, next in
        guard last.open != next.open else { return }

        syncOpenCount(next.open)

        if last.focusing == next.focusing { drawers.holdSlide() }

        if next.open {
          // oxlint-disable-next-line visor/comments -- leaving Focus slides the page to where it ends, so the drawer's room is taken from the start
          if last.focusing { setReserved(true) }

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

struct DrawerHandle: View {
  static let width: CGFloat = 12
  @Environment(AppModel.self) private var app
  @Environment(DrawerWidths.self) private var drawers
  let drawer: DrawerWidths.Drawer
  let shown: Double
  let edge: HorizontalEdge

  var body: some View {
    DrawerHandleHost(
      edge: edge,
      dragging: drawer.isDragging,
      onDrag: { drawer.drag(from: shown, by: $0) },
      onEnd: {
        guard drawer.isDragging else { return }

        drawer.endDrag()
        drawers.save(drawer, in: app)
      },
      onReset: { change(to: drawer.limits.default) }
    )
    .frame(width: Self.width)
    .ignoresSafeArea()
    .accessibilityElement()
    .accessibilityLabel("Width")
    .accessibilityValue("\(Int(shown)) points")
    .accessibilityAdjustableAction { direction in
      change(to: shown + (direction == .increment ? 20 : -20))
    }
  }

  private func change(to width: Double) {
    drawer.set(width)
    drawers.save(drawer, in: app)
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI overlays over hosted AppKit views can lose drag events and resize cursors, so this handle is AppKit's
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
  // oxlint-disable-next-line visor/comments -- AppKit works out where a movable window can be dragged after every layout, so the window isn't movable during the drag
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
