import AppKit
import Observation
import SwiftUI
import VisorKit

struct PaneDragItem: Equatable {
  let title: String
  let pages: [Route]
  var place: Place?
  var pane: PaneID?
  private var mark: Image?

  init(place: Place) {
    title = place.title
    pages = place.path
    self.place = place
  }

  init(title: String, pages: [Route]) {
    self.title = title
    self.pages = pages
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
  static let shared = PaneDrag(store: .shared, app: .shared)

  private static let leaving = 40.0

  private let store: PaneStore
  private let app: AppModel
  private(set) var item: PaneDragItem?
  private(set) var drop: PaneDrop?
  private(set) var pointer: CGPoint?
  private(set) var lifted: PaneDragItem?
  @ObservationIgnored private var escape: Any?
  // oxlint-disable-next-line visor/comments -- SwiftUI keeps sending a gesture's changes after Escape
  /// SwiftUI keeps reporting a gesture until the button comes up, so one cancelled with Escape stays cancelled
  /// until then, and its release drops nothing.
  @ObservationIgnored private var cancelled = false

  init(store: PaneStore, app: AppModel) {
    self.store = store
    self.app = app
  }

  func track(_ item: PaneDragItem, at pointer: CGPoint) {
    guard !cancelled else { return }

    if escape == nil {
      escape = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
        guard KeyChord(event)?.key == "Escape" else { return event }

        MainActor.assumeIsolated { self?.cancel() }

        return nil
      }
    }

    self.pointer = pointer
    aim(item, at: CGPoint(x: pointer.x - store.area.minX, y: pointer.y - store.area.minY))
  }

  // oxlint-disable-next-line visor/comments -- a pane's NSHostingView has its own global coordinate space
  /// A drag that starts inside a pane reports its place in that pane's own hosting view, so the pointer is read
  /// from the window instead.
  func carry(_ item: PaneDragItem) {
    guard let canvas = store.canvas, let window = canvas.window else { return }

    let at = canvas.convert(window.mouseLocationOutsideOfEventStream, from: nil)

    track(item, at: CGPoint(x: store.area.minX + at.x, y: store.area.minY + at.y))
  }

  func lift(conversation key: String?) {
    lifted = key.flatMap { key in
      app.conversation(key).map { PaneDragItem(title: $0.summary, pages: app.routes(toConversation: key)) }
    }

    if lifted == nil, pointer == nil { clear() }
  }

  func hover(_ item: PaneDragItem, at point: CGPoint) { aim(item, at: point) }

  func leave() {
    if pointer == nil { clear() }
  }

  func release() {
    let held = cancelled ? nil : item

    cancelled = false

    if let held, land(held) { Haptics.levelChange() }

    clear()
  }

  private func land(_ item: PaneDragItem) -> Bool {
    guard let pane = item.pane else { return drop.map { store.land(item.pages, on: $0.target) } ?? false }

    if let drop { return store.move(pane, to: drop.target) }

    guard let pointer, !store.area.insetBy(dx: -Self.leaving, dy: -Self.leaving).contains(pointer),
      PaneWindows.shared.room
    else { return false }

    PaneWindows.shared.float(pane)

    return store.floats(pane)
  }

  private func cancel() {
    cancelled = true
    clear()
  }

  private func aim(_ item: PaneDragItem, at point: CGPoint) {
    var next = PaneDrop.find(at: point, in: store.shown, bounds: store.bounds)

    if let pane = item.pane, let target = next?.target, !store.canMove(pane, to: target) { next = nil }

    if next?.target != drop?.target { Haptics.alignment() }

    self.item = item
    drop = next
  }

  private func clear() {
    if let escape { NSEvent.removeMonitor(escape) }

    escape = nil
    item = nil
    drop = nil
    pointer = nil
  }

  #if DEBUG
    // oxlint-disable-next-line visor/comments -- -paneState is passed by the screenshot capture scripts
    /// For screenshots: a place held over one side of a pane, or of the whole layout with no pane, as a drag off the
    /// rail leaves it.
    func pose(_ place: Place, over pane: PaneID?, _ side: PaneSide) {
      guard let frame = pane.map({ store.shown.frames(in: store.bounds).panes[$0] }) ?? store.bounds else { return }

      let across = side.axis == .row ? frame.width : frame.height
      let depth =
        pane == nil
        ? PaneDrop.edgeReach / 2
        : min(max(across / 4, PaneDrop.zoneDepth.lowerBound), PaneDrop.zoneDepth.upperBound) * 0.75
      let point =
        switch side {
        case .left: CGPoint(x: frame.minX + depth, y: frame.minY + frame.height * 0.6)
        case .right: CGPoint(x: frame.maxX - depth, y: frame.minY + frame.height * 0.6)
        case .up: CGPoint(x: frame.minX + frame.width * 0.6, y: frame.minY + depth)
        case .down: CGPoint(x: frame.minX + frame.width * 0.6, y: frame.maxY - depth)
        }

      pointer = CGPoint(x: store.area.minX + point.x, y: store.area.minY + point.y)
      aim(PaneDragItem(place: place), at: point)
    }
  #endif
}

extension PaneStore {
  func land(_ pages: [Route], on target: PaneDropTarget) -> Bool {
    let pane: PaneID? =
      switch target {
      case .onto(let pane): pane
      case .beside(let pane, let side): open(side, beside: pane)
      case .along(let side): open(along: side)
      }

    guard let pane else { return false }

    fill(pane, with: pages)
    focus(pane)

    return true
  }
}
