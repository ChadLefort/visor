import AppKit
import Observation
import VisorKit

@Observable
final class BrowserStart {
  var query = "" {
    didSet { if query != oldValue { cursor = nil } }
  }
  var typing = false
  var customizing = false
  private(set) var selectToken = 0
  private(set) var cursor: String?
  fileprivate(set) var holdsKeys = false
  private(set) var recents: [NewTabPage.Item] = []

  @ObservationIgnored fileprivate(set) weak var keys: StartKeysView?
  @ObservationIgnored private var frames: [String: CGRect] = [:]
  @ObservationIgnored fileprivate var stops: [StartStop] = []

  init() { readRecents() }

  func readRecents() {
    recents = BrowserHistory.visits().map { NewTabPage.Item(url: $0.url, title: $0.title, icon: $0.icon) }
  }

  func focusField() {
    typing = true
    selectToken += 1
  }

  func clear() {
    query = ""
    focusField()
  }

  func opened() {
    query = ""
    typing = false
    customizing = false
  }

  func canLand(in window: NSWindow) -> Bool { keys?.window === window }

  func land() {
    guard let keys, let window = keys.window else { return }

    window.makeFirstResponder(keys)
    if cursor == nil { cursor = stops.first?.id }
    VimFocus.shared.syncResponder(in: window)
  }

  func drew(_ stop: String, at frame: CGRect?) { frames[stop] = frame }

  func walk(_ step: NewTabWalk.Step) {
    guard let cursor, stops.contains(where: { $0.id == cursor }) else {
      cursor = stops.first?.id

      return
    }

    let shown = Set(stops.map(\.id))

    if let next = NewTabWalk.next(from: cursor, step, frames: frames.filter { shown.contains($0.key) }) {
      self.cursor = next
    }
  }

  fileprivate func jump(last: Bool) { cursor = last ? stops.last?.id : stops.first?.id }

  fileprivate func jumpSection(forward: Bool) {
    let sections = stops.reduce(into: [NewTab.SectionID]()) { if $0.last != $1.section { $0.append($1.section) } }
    let at = stops.first { $0.id == cursor }.flatMap { sections.firstIndex(of: $0.section) } ?? 0
    let next = at + (forward ? 1 : -1)

    if sections.indices.contains(next) { cursor = stops.first { $0.section == sections[next] }?.id }
  }
}

struct StartStop: Identifiable, Hashable {
  let section: NewTab.SectionID
  let url: String

  var id: String { Self.id(section, url) }

  static func id(_ section: NewTab.SectionID, _ url: String) -> String { "\(section.rawValue) \(url)" }
}

// oxlint-disable-next-line visor/comments -- SwiftUI buttons take keyboard focus only with Keyboard Navigation on in System Settings
/// Takes the keys for the page's tiles, buttons and rows, which SwiftUI gives none while Keyboard Navigation is off.
final class StartKeysView: NSView, VimJumpingTarget {
  let start: BrowserStart
  var open: (String) -> Void = { _ in }

  init(start: BrowserStart) {
    self.start = start
    super.init(frame: .zero)
    start.keys = self
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  var stops: [StartStop] {
    get { start.stops }
    set { start.stops = newValue }
  }

  override var acceptsFirstResponder: Bool { true }

  override func becomeFirstResponder() -> Bool {
    start.holdsKeys = true

    return true
  }

  override func resignFirstResponder() -> Bool {
    start.holdsKeys = false

    return true
  }

  func read(_ motion: VimMotion, count: Int) -> Bool {
    switch motion {
    case .down: walk(.down, count)
    case .up: walk(.up, count)
    case .left: walk(.left, count)
    case .right: walk(.right, count)
    case .halfDown, .pageDown: walk(.down, 4)
    case .halfUp, .pageUp: walk(.up, 4)
    case .first: start.jump(last: false)
    case .last: start.jump(last: true)
    case .center: break
    }

    return true
  }

  func jump(forward: Bool, sections: Bool) {
    if sections { start.jumpSection(forward: forward) } else { walk(forward ? .right : .left, 1) }
  }

  override func keyDown(with event: NSEvent) {
    guard event.modifierFlags.isDisjoint(with: [.command, .control, .option]) else {
      return super.keyDown(with: event)
    }

    switch event.specialKey {
    case .downArrow: return walk(.down, 1)
    case .upArrow: return walk(.up, 1)
    case .leftArrow: return walk(.left, 1)
    case .rightArrow: return walk(.right, 1)
    case .carriageReturn, .enter: return openCursor()
    default: break
    }

    switch event.charactersIgnoringModifiers {
    case " ": openCursor()
    case "i", "/", "\u{1B}": start.focusField()
    default: super.keyDown(with: event)
    }
  }

  private func walk(_ step: NewTabWalk.Step, _ count: Int) {
    for _ in 0..<count { start.walk(step) }
  }

  private func openCursor() {
    if let stop = stops.first(where: { $0.id == start.cursor }) { open(stop.url) }
  }
}
