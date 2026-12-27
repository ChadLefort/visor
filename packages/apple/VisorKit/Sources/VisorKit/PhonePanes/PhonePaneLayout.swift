import CoreGraphics

public struct PhonePaneLayout: Equatable, Sendable {
  public static let gap = 12.0
  private static let leastShare = 0.1
  private static let cancelReach = 44.0

  public private(set) var workspace: PaneWorkspace

  public init(pane: PaneID) { workspace = PaneWorkspace(pane: pane) }

  public init?(_ workspace: PaneWorkspace) {
    guard workspace.sound, workspace.panes.count <= PaneLimits.shared.foldablePanes, Self.halves(workspace.root) else {
      return nil
    }

    self.workspace = workspace
  }

  public var panes: [PaneID] { workspace.panes }
  public var focused: PaneID { workspace.focused }
  public var filled: PaneID? { workspace.maximized }

  private var recent: [PaneID] {
    workspace.focusOrder + panes.filter { !workspace.focusOrder.contains($0) }
  }

  func placed(most: Int) -> [PaneID] {
    let used = Set(recent.prefix(most))

    return panes.filter(used.contains)
  }

  public func shown(most: Int) -> [PaneID] { filled.map { [$0] } ?? placed(most: most) }

  public func waiting(most: Int) -> [PaneID] {
    let placed = placed(most: most)

    return panes.filter { !placed.contains($0) }
  }

  public func canAdd(most: Int) -> Bool { panes.count < most }

  public mutating func add(_ new: PaneID, first: Bool = true) {
    let next: PaneWorkspace?

    if case .split(_, let halves, _) = workspace.root {
      let target = halves.contains(.leaf(focused)) ? focused : halves.lazy.compactMap(Self.pane).first

      next = target.flatMap { workspace.adding(new, beside: $0, .left) }
    } else {
      next = workspace.adding(new, beside: focused, first ? .up : .down)
    }

    if let next { workspace = next }
  }

  public mutating func close(_ pane: PaneID) -> Bool {
    if panes.count == 2 { showAll() }

    guard workspace.close(pane) else { return false }

    if case .split(.row, _, _) = workspace.root { workspace.turn() }

    return true
  }

  public var covered: [PaneID] { filled.map { filled in panes.filter { $0 != filled } } ?? [] }

  public mutating func closeCovered() {
    for pane in covered { _ = close(pane) }
  }

  public mutating func focus(_ pane: PaneID) { workspace.focus(pane) }

  public mutating func fill(_ pane: PaneID) {
    if filled != pane { workspace.toggleMaximized(pane) }
  }

  public mutating func showAll() {
    if let filled { workspace.toggleMaximized(filled) }
  }

  public mutating func bringUpWaiting(most: Int) {
    let waiting = Set(waiting(most: most))

    showAll()

    for pane in recent.reversed() where waiting.contains(pane) { focus(pane) }
  }

  public mutating func swap(_ gap: PhoneGap) {
    if let before = gap.before, let after = gap.after, panes.count > 2, gap.divider.path.isEmpty {
      let focused = focused

      if let swapped = workspace.swapping(before, with: after) { workspace = swapped }

      workspace.resize(gap.divider, to: 1 - workspace.firstShare)
      focus(focused)
    } else {
      workspace.swapSides(of: gap.divider)
    }
  }

  public func dropping(
    _ pane: PaneID, at point: CGPoint, heading: CGPoint? = nil, in window: PhoneWindow
  ) -> PhonePaneLayout? {
    var next = self

    if window.loses(point, heading: heading ?? point) { return next.close(pane) ? next : nil }

    if panes.contains(pane) {
      let over = frames(in: window).panes.first { $0.value.visible && $0.value.frame.contains(point) }?.key

      guard let over, let swapped = workspace.swapping(pane, with: over) else { return nil }

      next.workspace = swapped
    } else {
      let middle = CGPoint(x: window.area.midX, y: window.area.midY)

      guard hypot(point.x - middle.x, point.y - middle.y) > Self.cancelReach else { return nil }

      next.add(pane, first: window.isWide ? point.x < middle.x : point.y < middle.y)
    }

    return next
  }

  public mutating func resize(_ gap: PhoneGap, to share: Double) {
    workspace.resize(gap.divider, to: min(max(share, Self.leastShare), 1 - Self.leastShare))
  }

  public mutating func rename(_ pane: PaneID, to new: PaneID) { workspace.replace(pane, with: new) }

  static func pane(_ node: PaneNode) -> PaneID? {
    if case .leaf(let pane) = node { pane } else { nil }
  }

  private static func halves(_ root: PaneNode) -> Bool {
    guard case .split(let axis, let halves, _) = root else { return true }

    return axis == .column && halves.count == 2 && halves.allSatisfy { $0.leaves.count <= 2 }
  }
}

extension PaneWorkspace {
  var firstShare: Double {
    if case .split(_, _, let shares) = root { shares[0] } else { 1 }
  }
}
