import AppKit
import Carbon.HIToolbox
import Observation
import SwiftUI
import VisorKit

struct PaneDragItem: Equatable {
  let title: String
  let pages: [Route]
  var place: Place?
  var pane: PaneID?
  private(set) var home: PaneID?
  private(set) var landed: ((PaneID) -> Void)?
  private var mark: Image?

  init(place: Place) {
    title = place.title
    pages = place.path
    self.place = place
  }

  init(title: String, pages: [Route], home: PaneID? = nil, landed: ((PaneID) -> Void)? = nil) {
    self.title = title
    self.pages = pages
    self.home = home
    self.landed = landed
  }

  init(pane: PaneID, title: String, icon: Image) {
    self.title = title
    self.pane = pane
    pages = []
    mark = icon
  }

  var icon: Image { mark ?? place?.paneIcon ?? pages.last?.paneIcon ?? Image(systemName: "doc") }

  static func == (one: PaneDragItem, other: PaneDragItem) -> Bool {
    one.title == other.title && one.pages == other.pages && one.place == other.place && one.pane == other.pane
  }
}

@Observable
final class PaneDrag {
  struct Settling: Equatable {
    let id: UUID
    let item: PaneDragItem
    let from: CGPoint
    let to: CGPoint
    let dropped: Bool
  }

  static let shared = PaneDrag(store: .shared, app: .shared)

  private static let leaving = 40.0
  private static let escapeSignature = OSType(0x5044_5247)
  private static let escapeID: UInt32 = 1

  private struct DropCache {
    let workspaceID: String
    let root: PaneNode
    let maximized: PaneID?
    let bounds: CGRect
    let draggedPane: PaneID?
    let index: PaneDropIndex
    var allowed: [PaneDropTarget: Bool] = [:]
  }

  private let store: PaneStore
  private let app: AppModel
  private(set) var item: PaneDragItem?
  private(set) var drop: PaneDrop?
  private(set) var hasPointer = false
  private(set) var lifted: PaneDragItem?
  private(set) var settling: Settling?
  @ObservationIgnored private(set) var pointer: CGPoint?
  @ObservationIgnored var onPointerMove: ((CGPoint?) -> Void)?
  // oxlint-disable-next-line visor/comments -- SwiftUI doesn't say when the toolbar moves the tab strip, so a tab's frame is read from its view
  @ObservationIgnored let tabViews = NSMapTable<NSString, NSView>.strongToWeakObjects()
  @ObservationIgnored private var dropCache: DropCache?
  @ObservationIgnored private var escape: Any?
  @ObservationIgnored private var escapeHotKey: EventHotKeyRef?
  @ObservationIgnored private var escapeHandler: EventHandlerRef?
  @ObservationIgnored private var resign: NSObjectProtocol?
  @ObservationIgnored private var origin: CGPoint?
  @ObservationIgnored private var outside = false
  // oxlint-disable-next-line visor/comments -- SwiftUI keeps reporting a gesture after Escape until the button comes up, so a cancelled one stays cancelled and its release drops nothing
  @ObservationIgnored private(set) var isCancelled = false

  init(store: PaneStore, app: AppModel) {
    self.store = store
    self.app = app
  }

  isolated deinit {
    clear()
  }

  var carries: Bool { item != nil || lifted != nil }

  func track(_ item: PaneDragItem, at pointer: CGPoint, from start: CGPoint? = nil) {
    guard !isCancelled else { return }

    settling = nil

    if origin == nil { origin = start ?? pointer }

    watchEscape()

    setPointer(pointer)
    updateDropTab(at: pointer)
    aim(item, at: CGPoint(x: pointer.x - store.area.minX, y: pointer.y - store.area.minY))

    if item.pane != nil {
      let far = outsideWindow(pointer) && PaneWindows.shared.room

      if far, !outside { Haptics.levelChange() }

      outside = far
    }
  }

  // oxlint-disable-next-line visor/comments -- a pane's NSHostingView has its own global coordinate space, so the pointer is read from the window instead
  func carry(_ item: PaneDragItem) {
    guard let canvas = store.canvas, let window = canvas.window else { return }

    let point =
      if let current = NSApp.currentEvent, current.window === window {
        current.locationInWindow
      } else {
        window.mouseLocationOutsideOfEventStream
      }
    let at = canvas.convert(point, from: nil)
    let start: CGPoint? =
      origin == nil
      ? item.pane.flatMap { pane in
        store.shown.frames(in: store.bounds).panes[pane].map {
          CGPoint(x: store.area.minX + $0.midX, y: store.area.minY + $0.minY + PaneHeader.height / 2)
        }
      }
      : nil

    track(item, at: CGPoint(x: store.area.minX + at.x, y: store.area.minY + at.y), from: start)
  }

  func lift(_ next: PaneDragItem?) {
    lifted = next

    if lifted == nil, pointer == nil { clear() }
  }

  func hover(_ item: PaneDragItem, at point: CGPoint) { aim(item, at: point) }

  func leave() {
    if pointer == nil { clear() }
  }

  func hover(tab: String) {
    if lifted != nil, store.dropTab != tab { store.dropTab = tab }
  }

  func leave(tab: String) {
    if lifted != nil, store.dropTab == tab { store.dropTab = nil }
  }

  func release(onTab tab: String) {
    guard let held = lifted else { return }

    store.show(tab)

    let pane = store.shown.focused
    let waits = if case .empty? = store.models[pane]?.showing { true } else { false }

    if let landed = store.land(held.pages, on: waits ? .onto(pane) : .beside(pane, .right)) {
      held.landed?(landed)
      Haptics.levelChange()
    } else {
      NSSound.beep()
    }

    lifted = nil
    clear()
  }

  func retreat() { clear() }

  func abort() {
    if let held = item, let current = pointer, let start = origin {
      beginSettle(item: held, from: current, to: start, dropped: false)
    }

    isCancelled = false
    clear()
  }

  func release() {
    let held = isCancelled ? nil : item
    let current = pointer
    let targetDrop = drop
    let start = origin

    isCancelled = false

    if let held {
      switch land(held) {
      case .docked:
        Haptics.levelChange()

        if current == nil { lifted = nil }

        if let current, let lit = targetDrop?.lit {
          let to = CGPoint(x: store.area.minX + lit.midX, y: store.area.minY + lit.midY)

          beginSettle(item: held, from: current, to: to, dropped: true)
        }
      case .away:
        break
      case .none:
        let stillHere = held.pane.map { store.shown.panes.contains($0) } ?? true

        if stillHere, let current, let start { beginSettle(item: held, from: current, to: start, dropped: false) }
      }
    }

    clear()
  }

  private enum Outcome {
    case none, docked, away
  }

  private func land(_ item: PaneDragItem) -> Outcome {
    guard let pane = item.pane else {
      guard let drop, let landed = store.land(item.pages, on: drop.target) else { return .none }

      item.landed?(landed)

      return .docked
    }

    if let tab = store.dropTab, store.workspaces.contains(where: { $0.id == tab && !$0.panes.contains(pane) }) {
      return store.move(pane, toWorkspace: tab) ? .away : .none
    }

    if let drop { return store.move(pane, to: drop.target) ? .docked : .none }

    guard let pointer, outsideWindow(pointer), PaneWindows.shared.room else { return .none }

    PaneWindows.shared.float(pane)

    return store.floats(pane) ? .away : .none
  }

  private func outsideWindow(_ pointer: CGPoint) -> Bool {
    if let canvas = store.canvas, let window = canvas.window {
      let inCanvas = CGPoint(x: pointer.x - store.area.minX, y: pointer.y - store.area.minY)
      let inWindow = canvas.convert(inCanvas, to: nil)
      let frame = CGRect(origin: .zero, size: window.frame.size)

      return !frame.insetBy(dx: -Self.leaving, dy: -Self.leaving).contains(inWindow)
    }

    let frame = CGRect(origin: .zero, size: CGSize(width: store.area.maxX, height: store.area.maxY))

    return !frame.insetBy(dx: -Self.leaving, dy: -Self.leaving).contains(pointer)
  }

  private func watchEscape() {
    if escape == nil {
      escape = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
        guard let chord = KeyChord(event), chord.key == "Escape", !chord.held else { return event }

        MainActor.assumeIsolated { self?.cancel() }

        return nil
      }
    }

    // oxlint-disable-next-line visor/comments -- AppKit drops keyDown before sendEvent during DragGesture tracking
    if escapeHotKey == nil, NSApp.isActive, self === Self.shared {
      var pressed = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
      let installed = InstallEventHandler(
        GetApplicationEventTarget(),
        { _, event, _ in
          var key = EventHotKeyID()
          let read = GetEventParameter(
            event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
            MemoryLayout<EventHotKeyID>.size, nil, &key)

          guard read == noErr else { return OSStatus(eventNotHandledErr) }

          return MainActor.assumeIsolated {
            guard key.signature == PaneDrag.escapeSignature, key.id == PaneDrag.escapeID else {
              return OSStatus(eventNotHandledErr)
            }

            PaneDrag.shared.cancel()

            return noErr
          }
        }, 1, &pressed, nil, &escapeHandler)

      if installed == noErr {
        let id = EventHotKeyID(signature: Self.escapeSignature, id: Self.escapeID)

        if RegisterEventHotKey(UInt32(kVK_Escape), 0, id, GetApplicationEventTarget(), 0, &escapeHotKey) != noErr {
          if let escapeHandler { RemoveEventHandler(escapeHandler) }

          escapeHandler = nil
          escapeHotKey = nil
        }
      }
    }

    if resign == nil {
      resign = NotificationCenter.default.addObserver(
        forName: NSApplication.didResignActiveNotification, object: NSApp, queue: .main
      ) { [weak self] _ in
        MainActor.assumeIsolated { self?.abort() }
      }
    }
  }

  private func cancel() {
    if let held = item, let current = pointer, let start = origin {
      beginSettle(item: held, from: current, to: start, dropped: false)
    }

    isCancelled = true
    clear()
  }

  private func aim(_ item: PaneDragItem, at point: CGPoint) {
    let workspace = store.shown
    let bounds = store.bounds
    var cache = dropCache

    if cache == nil || cache?.workspaceID != workspace.id || cache?.root != workspace.root
      || cache?.maximized != workspace.maximized || cache?.bounds != bounds || cache?.draggedPane != item.pane
    {
      cache = DropCache(
        workspaceID: workspace.id, root: workspace.root, maximized: workspace.maximized, bounds: bounds,
        draggedPane: item.pane, index: PaneDropIndex(workspace: workspace, bounds: bounds))
    }

    var next = cache?.index.find(at: point)

    if let pane = item.pane, let target = next?.target {
      let allowed: Bool

      if let cached = cache?.allowed[target] {
        allowed = cached
      } else {
        allowed = store.canMove(pane, to: target)
        cache?.allowed[target] = allowed
      }

      if !allowed { next = nil }
    }

    dropCache = cache

    if next?.target != drop?.target { Haptics.alignment() }

    self.item = item
    drop = next
  }

  private func setPointer(_ next: CGPoint?) {
    pointer = next
    hasPointer = next != nil
    onPointerMove?(next)
  }

  var tabFrames: [String: CGRect] {
    Dictionary(
      uniqueKeysWithValues: store.workspaces.compactMap { workspace in
        guard let view = tabViews.object(forKey: workspace.id as NSString), let content = view.window?.contentView
        else { return nil }

        let frame = view.convert(view.bounds, to: nil)

        return (
          workspace.id,
          CGRect(x: frame.minX, y: content.bounds.height - frame.maxY, width: frame.width, height: frame.height)
        )
      })
  }

  private func updateDropTab(at point: CGPoint) {
    store.dropTab = tabFrames.first { $0.value.contains(point) }?.key
  }

  private func beginSettle(item: PaneDragItem, from: CGPoint, to: CGPoint, dropped: Bool) {
    guard onPointerMove != nil else { return }

    settling = Settling(id: UUID(), item: item, from: from, to: to, dropped: dropped)
  }

  func settled(_ id: UUID?) {
    if settling?.id == id { settling = nil }
  }

  private func clear() {
    if let escape { NSEvent.removeMonitor(escape) }

    if let escapeHotKey { UnregisterEventHotKey(escapeHotKey) }

    if let escapeHandler { RemoveEventHandler(escapeHandler) }

    if let resign { NotificationCenter.default.removeObserver(resign) }

    escape = nil
    escapeHotKey = nil
    escapeHandler = nil
    resign = nil
    dropCache = nil
    item = nil
    drop = nil

    if pointer != nil || hasPointer { setPointer(nil) }

    store.dropTab = nil
    origin = nil
    outside = false
    store.canvas?.releaseDragged()
  }
}

extension View {
  @ViewBuilder
  func paneLiftable(
    _ id: String, name: String, lift: @escaping (RowLift) -> Void = { _ in }, landed: ((PaneID) -> Void)? = nil,
    pages: (() -> [Route]?)?
  ) -> some View {
    if let pages {
      // oxlint-disable-next-line visor/comments -- with .draggable at a row's root a macOS List drags it itself and never tells the row its drag began, so it sits inside a stack
      HStack(spacing: 0) {
        liftable(id, name: name) { now in
          lift(now)
          PaneDrag.shared.lift(
            now == .held ? pages().map { PaneDragItem(title: name, pages: $0, landed: landed) } : nil)
        }
      }
    } else {
      self
    }
  }
}

extension PaneStore {
  func land(_ pages: [Route], on target: PaneDropTarget) -> PaneID? {
    let pane: PaneID? =
      switch target {
      case .onto(let pane): pane
      case .beside(let pane, let side): open(side, beside: pane)
      case .along(let side): open(along: side)
      }

    guard let pane else { return nil }

    fill(pane, with: pages)
    focus(pane)

    return pane
  }
}
