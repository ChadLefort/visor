import AppKit
import Observation
import SwiftUI
import VisorKit

final class PaneWindows: NSObject, NSWindowDelegate {
  static let shared = PaneWindows(store: .shared, app: .shared)

  private static let comfortable = CGSize(width: 720, height: 520)
  private static let settle = 0.3

  private let store: PaneStore
  private let app: AppModel
  private var windows: [PaneID: PaneWindow] = [:]
  private var docking: [PaneID: PaneHandedPage] = [:]
  private var dragging: PaneID?
  private var draggingItem: PaneDragItem?
  private var dragCancelled = false
  private var dragUp: Any?
  private var dragEscape: Any?
  private var dragPoll: Timer?
  // oxlint-disable-next-line visor/comments -- an NSHostingView made during a SwiftUI update sends its toolbar to that scene
  /// What a pane's page reads from the main window. It arrives during the main window's update, and a view made
  /// then would send its toolbar items to the main window's toolbar, so the windows wait for the update to end.
  var environment: PaneEnvironment? {
    didSet {
      if oldValue == nil { Task { @MainActor in reconcile() } }
    }
  }

  init(store: PaneStore, app: AppModel) {
    self.store = store
    self.app = app
    super.init()
    watch()
  }

  var room: Bool { store.floating.count < PaneLimits.shared.floating }

  func float(_ pane: PaneID, keys: Bool = true) {
    let origin = origin(of: pane)

    store.canvas?.rememberKeys()

    guard store.float(pane, to: Self.frame(over: origin)), let floated = store.floating.last else {
      return NSSound.beep()
    }

    open(floated, from: origin, keys: keys)
    Haptics.levelChange()
  }

  func dock(_ pane: PaneID, splitting side: PaneSide? = nil) {
    Task {
      guard await dock(pane, to: nil, keys: true) else {
        if store.floats(pane) { app.failure = PaneLimits.shared.refusal(to: "dock", beside: store.shown.panes.count) }

        return
      }

      Haptics.levelChange()

      if let side { store.split(side) }
    }
  }

  // oxlint-disable-next-line visor/comments -- AppKit leaves a Space behind when a full-screen window is closed
  /// A full-screen window leaves full screen first: closed where it is, AppKit keeps its Space with nothing in it.
  /// Only a dock that takes the keys brings the main window to the front.
  func dock(_ pane: PaneID, to target: PaneDropTarget?, keys: Bool) async -> Bool {
    guard let window = windows[pane] else { return false }

    await window.leaveFullScreen()

    guard windows[pane] === window, store.dock(pane, target, focusing: keys) else { return false }

    if store.chrome, let page = window.contentView as? PanePageView {
      docking[pane] = PaneHandedPage(page: page, responder: window.firstResponder as? NSView)
      page.removeFromSuperview()
    }

    reconcile()

    if keys { Self.main?.makeKeyAndOrderFront(nil) }

    return true
  }

  /// The page of a pane that was just docked, for the canvas that shows it next.
  func handBack(_ pane: PaneID) -> PaneHandedPage? { docking.removeValue(forKey: pane) }

  // oxlint-disable-next-line visor/comments -- NSWindow.makeKey gives the keys without reordering or activating
  /// Gives a floating pane's window, or the main one, the keys where it stands, which neither raises it nor
  /// activates the app.
  func focus(_ pane: PaneID?) { (pane.map { windows[$0] } ?? Self.main)?.makeKey() }

  func raise(_ pane: PaneID) { windows[pane]?.makeKeyAndOrderFront(nil) }

  func holdsPanes(_ window: NSWindow) -> Bool { window is PaneWindow || window === Self.main }

  func isMain(_ window: NSWindow) -> Bool { window === Self.main }

  func close(_ pane: PaneID) { windows[pane]?.performClose(nil) }

  func zoom(_ pane: PaneID) { windows[pane]?.zoom(nil) }

  func floatingWindow(for pane: PaneID) -> PaneWindow? { windows[pane] }

  // MARK: Windows

  static var main: NSWindow? {
    NSApp.windows.first { $0.identifier?.rawValue.hasPrefix(VisorWindow.main) == true }
  }

  private func watch() {
    withObservationTracking {
      _ = store.floating.map(\.pane)
      _ = app.signedOut
    } onChange: { [weak self] in
      Task { @MainActor in
        self?.reconcile()
        self?.watch()
      }
    }
  }

  private func reconcile() {
    let floating = app.signedOut ? [] : store.floating

    for window in Array(windows.values) where !floating.contains(where: { $0.pane == window.pane }) {
      retire(window)
    }

    for floated in floating { open(floated) }

    docking = docking.filter { store.models[$0.key] != nil }
  }

  private func open(_ floated: FloatingPane, from origin: CGRect? = nil, keys: Bool = false) {
    guard windows[floated.pane] == nil, let model = store.models[floated.pane], let environment else { return }

    let handed = store.canvas?.handOver(floated.pane)
    let page = handed?.page ?? PanePageView(model, in: environment)

    page.settle(floating: true)

    // oxlint-disable-next-line visor/comments -- screenshot runs keep the app's windows below every other app's
    // A screenshot run keeps the main window below every other app's, and a floating pane's goes where it is.
    let window = PaneWindow(pane: floated.pane, page: page, level: Self.main?.level ?? .normal)
    let frame = origin == nil ? Self.onScreen(floated.frame) : floated.frame
    let animate = origin != nil && !DeskMotion.still
    let startOrigin = origin.map {
      CGPoint(x: ($0.midX - frame.width / 2).rounded(), y: ($0.midY - frame.height / 2).rounded())
    }

    windows[floated.pane] = window
    window.delegate = self
    window.setFrame(
      CGRect(origin: animate ? (startOrigin ?? frame.origin) : frame.origin, size: frame.size), display: false)

    if animate { window.alphaValue = 0 }

    name(window, after: model)

    if keys { window.makeKeyAndOrderFront(nil) } else { window.orderFront(nil) }

    if keys, let handed { _ = page.takeKeys(for: model, last: handed.responder) }

    if animate { window.travel(to: frame.origin) }
  }

  private func retire(_ window: PaneWindow) {
    windows[window.pane] = nil

    guard window.styleMask.contains(.fullScreen) else { return window.close() }

    window.contentView = NSView()
    window.backgroundColor = NSColor(Palette.bg)

    Task {
      await window.leaveFullScreen()
      window.close()
    }
  }

  // oxlint-disable-next-line visor/comments -- macOS lists windows by title in the Window menu and Mission Control
  /// The Window menu and Mission Control list the window by its pane's name.
  private func name(_ window: PaneWindow, after model: PaneModel) {
    withObservationTracking {
      window.title = app.face(of: model).title
    } onChange: { [weak self, weak window] in
      Task { @MainActor in
        if let self, let window, self.windows[model.id] === window { self.name(window, after: model) }
      }
    }
  }

  // MARK: Frames

  private func origin(of pane: PaneID) -> CGRect? {
    if let frame = store.canvas?.screenFrame(of: pane) { return frame }

    guard let main = Self.main, main.isVisible, !store.area.isEmpty else { return nil }

    return CGRect(
      x: main.frame.minX + store.area.minX, y: main.frame.maxY - store.area.maxY, width: store.area.width,
      height: store.area.height)
  }

  private static func frame(over origin: CGRect?) -> CGRect {
    guard let origin else { return centred(comfortable) }

    let size = CGSize(width: max(origin.width, comfortable.width), height: max(origin.height, comfortable.height))
    let frame = CGRect(
      x: (origin.midX - size.width / 2).rounded(), y: (origin.midY - size.height / 2).rounded(), width: size.width,
      height: size.height)

    guard
      let screen = NSScreen.screens.first(where: { $0.frame.contains(CGPoint(x: origin.midX, y: origin.midY)) })
    else { return frame }

    return fitted(frame, in: screen.visibleFrame)
  }

  private static func onScreen(_ frame: CGRect) -> CGRect {
    let reach = 80.0
    let seen = NSScreen.screens.contains {
      let part = $0.visibleFrame.intersection(frame)

      return part.width >= reach && part.height >= reach
    }

    return seen ? frame : centred(frame.size)
  }

  private static func centred(_ size: CGSize) -> CGRect {
    guard let screen = (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame else {
      return CGRect(origin: .zero, size: size)
    }

    return fitted(
      CGRect(x: screen.midX - size.width / 2, y: screen.midY - size.height / 2, width: size.width, height: size.height),
      in: screen)
  }

  private static func fitted(_ frame: CGRect, in screen: CGRect) -> CGRect {
    let size = CGSize(width: min(frame.width, screen.width), height: min(frame.height, screen.height))

    return CGRect(
      x: min(max(frame.minX, screen.minX), screen.maxX - size.width).rounded(),
      y: min(max(frame.minY, screen.minY), screen.maxY - size.height).rounded(), width: size.width,
      height: size.height)
  }

  // MARK: NSWindowDelegate

  func windowDidBecomeKey(_ notification: Notification) {
    if let window = notification.object as? PaneWindow { store.follow(window.pane) }
  }

  func windowShouldClose(_ sender: NSWindow) -> Bool {
    guard let window = sender as? PaneWindow else { return true }

    if windows[window.pane] === window { store.close(window.pane) }

    return false
  }

  func windowDidMove(_ notification: Notification) {
    guard let window = notification.object as? PaneWindow, !window.traveling else { return }

    if window.manualDragging { return }

    placed(window)
    window.clearTitleDrag()
    dragged(window)
  }

  func dragMoved(_ window: PaneWindow, at screenPoint: CGPoint, manual: Bool) {
    guard !dragCancelled, !window.traveling, !window.styleMask.contains(.fullScreen), let main = Self.main,
      main.isVisible, let height = main.contentView?.bounds.height, let model = store.models[window.pane]
    else { return }

    let point = main.convertPoint(fromScreen: screenPoint)
    let local: CGPoint =
      if let canvas = store.canvas, canvas.window === main {
        canvas.convert(point, from: nil)
      } else {
        CGPoint(x: point.x - store.area.minX, y: height - point.y - store.area.minY)
      }

    guard store.bounds.contains(local) else {
      if dragging == window.pane {
        if window.alphaValue != 1 { window.alphaValue = 1 }

        draggingItem = nil
        PaneDrag.shared.leave()
      }

      return
    }

    let item: PaneDragItem

    if dragging == window.pane, let cached = draggingItem {
      item = cached
    } else {
      let face = app.face(of: model)

      item = PaneDragItem(pane: window.pane, title: face.title, icon: face.icon)
      draggingItem = item
    }

    dragging = window.pane
    PaneDrag.shared.hover(item, at: local)

    let nextAlpha: CGFloat = PaneDrag.shared.drop == nil ? 1 : 0.65

    if window.alphaValue != nextAlpha { window.alphaValue = nextAlpha }

    watchDrag(poll: !manual)
  }

  func endManualDrag(_ window: PaneWindow) {
    finishDrag()

    if windows[window.pane] === window { placed(window) }
  }

  func finishDrag() {
    if let dragUp { NSEvent.removeMonitor(dragUp) }

    if let dragEscape { NSEvent.removeMonitor(dragEscape) }

    dragUp = nil
    dragEscape = nil
    dragPoll?.invalidate()
    dragPoll = nil

    let cancelled = dragCancelled

    dragCancelled = false

    guard !cancelled, let pane = dragging else {
      if let pane = dragging { windows[pane]?.alphaValue = 1 }

      dragging = nil
      draggingItem = nil
      PaneDrag.shared.leave()

      return
    }

    dragging = nil
    draggingItem = nil
    windows[pane]?.alphaValue = 1

    let target = PaneDrag.shared.drop?.target

    PaneDrag.shared.leave()

    if let target {
      Task {
        if await dock(pane, to: target, keys: true) { Haptics.levelChange() }
      }
    }
  }

  private func dragged(_ window: PaneWindow?) {
    let held = NSEvent.pressedMouseButtons & 1 != 0 || NSApp.currentEvent?.type == .leftMouseDragged

    guard let window, held else { return }

    let screenPoint: CGPoint =
      if let current = NSApp.currentEvent, current.type == .leftMouseDragged, let currentWindow = current.window {
        currentWindow.convertPoint(toScreen: current.locationInWindow)
      } else {
        NSEvent.mouseLocation
      }

    dragMoved(window, at: screenPoint, manual: false)
  }

  private func watchDrag(poll shouldPoll: Bool) {
    if dragEscape == nil {
      dragEscape = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
        guard let chord = KeyChord(event), chord.key == "Escape", !chord.held else { return event }

        MainActor.assumeIsolated { self?.cancelDrag() }

        return nil
      }
    }

    guard shouldPoll else { return }

    if dragUp == nil {
      dragUp = NSEvent.addLocalMonitorForEvents(matching: .leftMouseUp) { [weak self] event in
        MainActor.assumeIsolated { self?.finishDrag() }

        return event
      }
    }

    // oxlint-disable-next-line visor/comments -- WindowServer title bar drags consume leftMouseUp before local monitors
    if dragPoll == nil {
      let poll = Timer(timeInterval: 0.05, repeats: true) { [weak self] _ in
        Task { @MainActor in
          if NSEvent.pressedMouseButtons & 1 == 0, NSApp.currentEvent?.type != .leftMouseDragged {
            self?.finishDrag()
          }
        }
      }

      RunLoop.main.add(poll, forMode: .common)
      dragPoll = poll
    }
  }

  private func cancelDrag() {
    dragCancelled = true

    if let pane = dragging { windows[pane]?.alphaValue = 1 }

    dragging = nil
    draggingItem = nil
    PaneDrag.shared.leave()
  }

  func windowDidResize(_ notification: Notification) { placed(notification.object as? PaneWindow) }

  func windowDidEnterFullScreen(_ notification: Notification) {
    (notification.object as? PaneWindow)?.enteredFullScreen()
  }

  func windowDidExitFullScreen(_ notification: Notification) {
    (notification.object as? PaneWindow)?.leftFullScreen()
  }

  func windowDidFailToEnterFullScreen(_ window: NSWindow) { (window as? PaneWindow)?.leftFullScreen() }

  func windowDidFailToExitFullScreen(_ window: NSWindow) { (window as? PaneWindow)?.leftFullScreen() }

  // oxlint-disable-next-line visor/comments -- AppKit reports a window's frame over and over while it is dragged
  /// AppKit reports the frame all through a drag, so it's kept once the window has been still for a moment.
  private func placed(_ window: PaneWindow?) {
    guard let window else { return }

    NSObject.cancelPreviousPerformRequests(withTarget: self, selector: #selector(keep), object: window)
    perform(#selector(keep), with: window, afterDelay: Self.settle)
  }

  @objc private func keep(_ window: PaneWindow) {
    guard windows[window.pane] === window, !window.traveling, !window.styleMask.contains(.fullScreen) else { return }

    store.keep(window.frame, of: window.pane)
  }
}

struct PaneWindowsAnchor: NSViewRepresentable {
  let environment: PaneEnvironment

  func makeNSView(context: Context) -> PaneWindowsAnchorView { PaneWindowsAnchorView() }

  func updateNSView(_ view: PaneWindowsAnchorView, context: Context) {
    PaneWindows.shared.environment = environment
  }
}

final class PaneWindowsAnchorView: NSView {
  private var observer: NSObjectProtocol?

  isolated deinit { observer.map(NotificationCenter.default.removeObserver) }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()
    observer.map(NotificationCenter.default.removeObserver)
    observer = window.map { window in
      NotificationCenter.default.addObserver(
        forName: NSWindow.didBecomeKeyNotification, object: window, queue: .main
      ) { _ in
        MainActor.assumeIsolated { PaneStore.shared.follow(nil) }
      }
    }
  }
}
