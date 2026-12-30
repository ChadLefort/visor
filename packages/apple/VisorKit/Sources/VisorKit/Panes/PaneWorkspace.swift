import CoreGraphics
import Foundation

public struct PaneWorkspace: Codable, Identifiable, Equatable, Sendable {
  public let id: String
  public var name: String
  public private(set) var root: PaneNode
  public private(set) var focused: PaneID
  public private(set) var maximized: PaneID?
  public private(set) var focusOrder: [PaneID]

  private enum CodingKeys: String, CodingKey {
    case id, name, root, focused, maximized, focusOrder
  }

  public init(id: String = PaneID().raw, name: String = "", pane: PaneID) {
    self.id = id
    self.name = Self.ownName(name)
    root = .leaf(pane)
    focused = pane
    focusOrder = [pane]
  }

  public init?(id: String = PaneID().raw, name: String = "", root: PaneNode, focused: PaneID?) {
    let root = root.normalized()
    let panes = root.leaves

    guard let first = panes.first, Set(panes).count == panes.count, panes.count <= PaneLimits.shared.panes else {
      return nil
    }

    self.id = id
    self.name = Self.ownName(name)
    self.root = root
    self.focused = focused.flatMap { panes.contains($0) ? $0 : nil } ?? first
    focusOrder = [self.focused]
  }

  public init(from decoder: Decoder) throws {
    let box = try decoder.container(keyedBy: CodingKeys.self)

    id = try box.decode(String.self, forKey: .id)
    name = Self.ownName(try box.decode(String.self, forKey: .name))
    root = try box.decode(PaneNode.self, forKey: .root)
    focused = try box.decode(PaneID.self, forKey: .focused)
    maximized = try box.decodeIfPresent(PaneID.self, forKey: .maximized)
    focusOrder = try box.decode([PaneID].self, forKey: .focusOrder)
  }

  public var panes: [PaneID] { root.leaves }

  public static func ownName(_ name: String) -> String {
    let name = name.trimmingCharacters(in: .whitespacesAndNewlines)

    return name.allSatisfy(\.isNumber) ? "" : String(name.prefix(PaneLimits.shared.workspaceName))
  }

  public var sound: Bool {
    let panes = panes

    return root == root.normalized() && Set(panes).count == panes.count && panes.contains(focused)
      && panes.count <= PaneLimits.shared.panes && maximized.map(panes.contains) != false
  }

  public func frames(in bounds: CGRect) -> PaneFrames {
    PaneFrames.solve(root, in: bounds, gap: PaneFrames.gap, least: PaneLimits.shared.least)
  }

  public mutating func focus(_ pane: PaneID) {
    guard panes.contains(pane) else { return }

    focused = pane
    focusOrder = [pane] + focusOrder.filter { $0 != pane }

    if maximized != nil { maximized = pane }
  }

  public func splitting(
    _ target: PaneID, _ side: PaneSide, share: Double = 0.5, new: PaneID, in bounds: CGRect
  ) -> PaneWorkspace? {
    guard let next = adding(new, beside: target, side, share: share) else { return nil }

    let frames = next.frames(in: bounds).panes
    let least = PaneLimits.shared.least

    return [target, new]
      .allSatisfy { (frames[$0]?.width ?? 0) >= least.width && (frames[$0]?.height ?? 0) >= least.height } ? next : nil
  }

  func adding(_ new: PaneID, beside target: PaneID, _ side: PaneSide, share: Double = 0.5) -> PaneWorkspace? {
    guard panes.contains(target), !panes.contains(new), panes.count < PaneLimits.shared.panes else { return nil }

    var next = self

    next.root = root.inserting(new, beside: target, side, share: share).normalized()
    next.maximized = nil
    next.focus(new)

    return next
  }

  public func splittingRoot(_ side: PaneSide, new: PaneID, in bounds: CGRect) -> PaneWorkspace? {
    guard !panes.contains(new), panes.count < PaneLimits.shared.panes else { return nil }

    var next = self

    next.root = root.inserting(new, along: side).normalized()
    next.maximized = nil

    let least = PaneLimits.shared.least

    guard next.frames(in: bounds).panes.values.allSatisfy({ $0.width >= least.width && $0.height >= least.height })
    else { return nil }

    next.focus(new)

    return next
  }

  public mutating func close(_ pane: PaneID) -> Bool {
    guard panes.contains(pane), let rest = root.removing(pane) else { return false }

    root = rest.normalized()
    focusOrder.removeAll { $0 == pane }

    if maximized == pane { maximized = nil }

    if focused == pane, let next = focusOrder.first ?? panes.first { focus(next) }

    return true
  }

  public func without(_ panes: Set<PaneID>) -> PaneWorkspace? {
    var next = self

    return panes.intersection(self.panes).allSatisfy { next.close($0) } ? next : nil
  }

  public func moving(_ pane: PaneID, beside target: PaneID, _ side: PaneSide, in bounds: CGRect) -> PaneWorkspace? {
    guard pane != target, panes.contains(pane), panes.contains(target), let rest = root.removing(pane) else {
      return nil
    }

    return placing(pane, in: rest.normalized().inserting(pane, beside: target, side), bounds)
  }

  public func moving(_ pane: PaneID, along side: PaneSide, in bounds: CGRect) -> PaneWorkspace? {
    guard panes.contains(pane), let rest = root.removing(pane) else { return nil }

    return placing(pane, in: rest.normalized().inserting(pane, along: side), bounds)
  }

  public func fitting(
    _ new: PaneID, first places: [(pane: PaneID, side: PaneSide)], in bounds: CGRect
  ) -> PaneWorkspace? {
    let frames = frames(in: bounds).panes
    let area = { (pane: PaneID) in (frames[pane]?.width ?? 0) * (frames[pane]?.height ?? 0) }
    let largest = panes.sorted { area($0) > area($1) }.flatMap { [(pane: $0, side: PaneSide.right), ($0, .down)] }

    return (places + largest).lazy.compactMap { splitting($0.pane, $0.side, new: new, in: bounds) }.first
  }

  public func swapping(_ pane: PaneID, with other: PaneID) -> PaneWorkspace? {
    guard pane != other, panes.contains(pane), panes.contains(other) else { return nil }

    let held = PaneID()
    var next = self

    next.root = root.replacing(pane, with: held).replacing(other, with: pane).replacing(held, with: other)
    next.maximized = nil
    next.focus(pane)

    return next
  }

  private func placing(_ pane: PaneID, in moved: PaneNode, _ bounds: CGRect) -> PaneWorkspace? {
    var next = self

    next.root = moved.normalized()
    next.maximized = nil

    let least = PaneLimits.shared.least
    let frames = next.frames(in: bounds)

    guard next.panes.contains(pane), frames.panes != self.frames(in: bounds).panes,
      frames.panes.values.allSatisfy({ $0.width >= least.width && $0.height >= least.height })
    else { return nil }

    next.focus(pane)

    return next
  }

  public mutating func replace(_ pane: PaneID, with new: PaneID) {
    guard panes.contains(pane), !panes.contains(new) else { return }

    root = root.replacing(pane, with: new)
    focusOrder = focusOrder.map { $0 == pane ? new : $0 }

    if focused == pane { focused = new }

    if maximized == pane { maximized = new }
  }

  public mutating func resize(_ divider: PaneDivider, to share: Double) {
    root = root.changing(at: divider.path[...]) { _, _, shares in
      guard shares.indices.contains(divider.index + 1) else { return shares }

      var parts = shares
      let both = shares[divider.index] + shares[divider.index + 1]

      parts[divider.index] = both * share
      parts[divider.index + 1] = both * (1 - share)

      return parts
    }
    .normalized()
  }

  mutating func swapSides(of divider: PaneDivider) {
    root = root.swappingSides(of: divider.index, at: divider.path[...])
  }

  mutating func turn() { root = root.turned() }

  public mutating func evenAll() { root = root.evened() }

  public mutating func toggleMaximized(_ pane: PaneID) {
    guard panes.contains(pane), panes.count > 1 else { return }

    if maximized == pane {
      maximized = nil
    } else {
      focus(pane)
      maximized = pane
    }
  }
}

public struct FloatingPane: Codable, Equatable, Sendable {
  public let pane: PaneID
  public var frame: CGRect

  public init(pane: PaneID, frame: CGRect) {
    self.pane = pane
    self.frame = frame
  }
}

public struct PaneLayout: Codable, Equatable, Sendable {
  public var workspaces: [PaneWorkspace]
  public var shown: String
  public var floating: [FloatingPane]
  public var contents: [String: PaneContent]

  public init(
    workspaces: [PaneWorkspace], shown: String, floating: [FloatingPane] = [], contents: [String: PaneContent]
  ) {
    self.workspaces = workspaces
    self.shown = shown
    self.floating = floating
    self.contents = contents
  }

  // oxlint-disable-next-line visor/comments -- layouts saved by older versions can hold VM desktop panes, which are gone
  public init(from decoder: any Decoder) throws {
    let stored = try decoder.container(keyedBy: CodingKeys.self)
    let contents = try stored.decode([String: StoredContent].self, forKey: .contents)
    let layout = PaneLayout(
      workspaces: try stored.decode([PaneWorkspace].self, forKey: .workspaces),
      shown: try stored.decode(String.self, forKey: .shown),
      floating: try stored.decode([FloatingPane].self, forKey: .floating),
      contents: contents.compactMapValues(\.known))

    self = layout.without(Set(contents.filter { $0.value.known == nil }.keys.map { PaneID($0) })) ?? layout
  }

  private struct StoredContent: Decodable {
    let known: PaneContent?

    init(from decoder: any Decoder) { known = try? PaneContent(from: decoder) }
  }

  public func without(_ panes: Set<PaneID>) -> PaneLayout? {
    let kept = workspaces.compactMap { $0.without(panes) }

    guard let first = kept.first else { return nil }

    return PaneLayout(
      workspaces: kept, shown: kept.contains { $0.id == shown } ? shown : first.id,
      floating: floating.filter { !panes.contains($0.pane) },
      contents: contents.filter { !panes.contains(PaneID($0.key)) })
  }

  public var sound: Bool {
    let panes = workspaces.flatMap(\.panes) + floating.map(\.pane)

    return !workspaces.isEmpty && workspaces.count <= PaneLimits.shared.workspaces
      && workspaces.allSatisfy(\.sound) && Set(panes).count == panes.count
      && floating.count <= PaneLimits.shared.floating
      && Set(workspaces.map(\.id)).count == workspaces.count && workspaces.contains { $0.id == shown }
  }

  public func opening(_ page: PaneContent, in pane: PaneID) -> PaneLayout {
    var next = self

    if let found = showing(page) {
      guard let at = workspaces.firstIndex(where: { $0.panes.contains(found) }) else { return self }

      next.shown = workspaces[at].id
      next.workspaces[at].focus(found)

      return next
    }

    if hasRoom {
      let workspace = PaneWorkspace(pane: pane)

      next.workspaces.append(workspace)
      next.shown = workspace.id
    } else {
      guard let replaced = lastPage, let at = workspaces.firstIndex(where: { $0.panes.contains(replaced) }) else {
        return self
      }

      next.contents[replaced.raw] = nil
      next.workspaces[at].replace(replaced, with: pane)
      next.workspaces[at].focus(pane)
      next.shown = workspaces[at].id
    }

    next.contents[pane.raw] = page

    return next
  }

  private var shownFirst: [PaneWorkspace] {
    workspaces.filter { $0.id == shown } + workspaces.filter { $0.id != shown }
  }

  private var lastPage: PaneID? {
    shownFirst.flatMap { $0.focusOrder + $0.panes }.first {
      if case .page = contents[$0.raw] { true } else { false }
    }
  }

  private func showing(_ page: PaneContent) -> PaneID? {
    (shownFirst.flatMap(\.panes) + floating.map(\.pane)).first { contents[$0.raw]?.shows(page) == true }
  }

  private var hasRoom: Bool {
    if workspaces.count == 1, workspaces[0].panes.count == 1, case .page = contents[workspaces[0].focused.raw] {
      return false
    }

    return workspaces.count < PaneLimits.shared.workspaces
  }
}

public enum PaneContent: Codable, Equatable, Sendable {
  case empty
  case newChat
  case page(place: String, paths: [String])
  case terminal(shell: String, folder: String? = nil, fontSize: Double? = nil)
  case rex(machine: String?, session: String, window: String)
  case browser(conversation: String? = nil, isGeneral: Bool? = nil, urls: [String] = [], active: Int = 0)
  case device(conversation: String? = nil, deviceId: String? = nil)

  func shows(_ page: PaneContent) -> Bool {
    guard case .page(let place, let paths) = self, case .page(let otherPlace, let otherPaths) = page else {
      return false
    }

    return paths.last == otherPaths.last && (paths.last != nil || place == otherPlace)
  }
}
