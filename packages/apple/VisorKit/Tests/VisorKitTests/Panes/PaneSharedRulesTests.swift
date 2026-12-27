import CoreGraphics
import Foundation
import Testing

@testable import VisorKit

private struct Rect: Decodable {
  let x, y, width, height: Double

  var rect: CGRect { CGRect(x: x, y: y, width: width, height: height) }
}

private struct Node: Decodable {
  let node: PaneNode

  private enum CodingKeys: String, CodingKey {
    case axis, children, shares
  }

  init(from decoder: any Decoder) throws {
    if let pane = try? decoder.singleValueContainer().decode(String.self) {
      node = .leaf(PaneID(pane))
    } else {
      let box = try decoder.container(keyedBy: CodingKeys.self)

      node = .split(
        axis: try box.decode(PaneAxis.self, forKey: .axis),
        children: try box.decode([Node].self, forKey: .children).map(\.node),
        shares: try box.decode([Double].self, forKey: .shares))
    }
  }
}

private struct Layout: Decodable {
  let root: Node
  let focused: PaneID
  let maximized: PaneID?
  let focusOrder: [PaneID]

  private struct Stored: Encodable {
    // swiftlint:disable:next unused_declaration - only the encoder reads it
    let id = "shared"
    // swiftlint:disable:next unused_declaration - only the encoder reads it
    let name = ""
    let root: PaneNode
    let focused: PaneID
    let maximized: PaneID?
    let focusOrder: [PaneID]
  }

  func workspace() throws -> PaneWorkspace {
    let stored = Stored(root: root.node, focused: focused, maximized: maximized, focusOrder: focusOrder)

    return try JSONDecoder().decode(PaneWorkspace.self, from: JSONEncoder().encode(stored))
  }
}

private struct Place: Decodable {
  let pane: PaneID
  let side: PaneSide
}

private struct Change: Decodable {
  let kind: String
  let pane, target, other, added: PaneID?
  let side: PaneSide?
  let share: Double?
  let places: [Place]?
  let divider: Int?

  func apply(to workspace: PaneWorkspace, in bounds: CGRect) throws -> PaneWorkspace? {
    var next = workspace

    switch kind {
    case "split":
      return workspace.splitting(try #require(pane), try #require(side), new: try #require(added), in: bounds)
    case "edge":
      return workspace.splittingRoot(try #require(side), new: try #require(added), in: bounds)
    case "close":
      return next.close(try #require(pane)) ? next : nil
    case "focus":
      next.focus(try #require(pane))
    case "maximize":
      next.toggleMaximized(try #require(pane))
    case "move":
      return workspace.moving(try #require(pane), beside: try #require(target), try #require(side), in: bounds)
    case "moveToEdge":
      return workspace.moving(try #require(pane), along: try #require(side), in: bounds)
    case "swap":
      return workspace.swapping(try #require(pane), with: try #require(other))
    case "fit":
      return workspace.fitting(
        try #require(added), first: try #require(places).map { ($0.pane, $0.side) }, in: bounds)
    case "even":
      next.evenAll()
    case "resize":
      next.resize(workspace.frames(in: bounds).dividers[try #require(divider)], to: try #require(share))
    default:
      Issue.record("no change called \(kind)")
    }

    return next
  }
}

private struct Target: Decodable {
  let kind: String
  let pane: PaneID?
  let side: PaneSide?

  var target: PaneDropTarget? {
    switch (kind, pane, side) {
    case ("beside", let pane?, let side?): .beside(pane, side)
    case ("onto", let pane?, _): .onto(pane)
    case ("along", _, let side?): .along(side)
    default: nil
    }
  }
}

private struct Rules: Decodable {
  struct Normalized: Decodable {
    let name: String
    let node, result: Node
  }

  struct Frames: Decodable {
    let name, layout: String
    let bounds: Rect
    let panes: [String: Rect]
    let dividers: [Rect]
  }

  struct Changed: Decodable {
    let name, layout: String
    let bounds: Rect
    let change: Change
    let result: Layout?
  }

  struct Divided: Decodable {
    let name, layout: String
    let bounds: Rect
    let divider: Int
    let position, share: Double
  }

  struct Snapped: Decodable {
    let name, layout: String
    let bounds: Rect
    let divider: Int
    let position, settled: Double
    let snapped: Bool
  }

  struct Neighbored: Decodable {
    let name, layout: String
    let bounds: Rect
    let pane: PaneID
    let side: PaneSide
    let recent: [PaneID]
    let neighbor: PaneID?
  }

  struct Dropped: Decodable {
    struct Point: Decodable {
      let x, y: Double
    }

    struct Landing: Decodable {
      let target: Target
      let lit: Rect
      let full: Bool
    }

    let name, layout: String
    let bounds: Rect
    let point: Point
    let drop: Landing?
  }

  struct Sound: Decodable {
    let name: String
    let layout: Layout
    let sound: Bool
  }

  let layouts: [String: Layout]
  let normalized: [Normalized]
  let frames: [Frames]
  let changes: [Changed]
  let dividers: [Divided]
  let snaps: [Snapped]
  let neighbors: [Neighbored]
  let drops: [Dropped]
  let sound: [Sound]

  func workspace(_ name: String) throws -> PaneWorkspace {
    try #require(layouts[name]).workspace()
  }
}

private func matches(_ node: PaneNode, _ other: PaneNode) -> Bool {
  switch (node, other) {
  case (.leaf(let pane), .leaf(let wanted)):
    return pane == wanted
  case (.split(let axis, let children, let shares), .split(let wanted, let others, let parts)):
    return axis == wanted && children.count == others.count && shares.count == parts.count
      && zip(children, others).allSatisfy(matches) && zip(shares, parts).allSatisfy { abs($0 - $1) < 0.000_01 }
  default:
    return false
  }
}

struct PaneSharedRulesTests {
  private let rules: Rules

  init() throws {
    rules = try sharedFixture("packages/shared/src/panes/pane-layout.fixtures.json")
  }

  @Test func treesNormalizeAsTheWebDoes() {
    for each in rules.normalized {
      #expect(matches(each.node.node.normalized(), each.result.node), "\(each.name)")
    }
  }

  @Test func sharesGiveTheSameFrames() throws {
    for each in rules.frames {
      let frames = try rules.workspace(each.layout).frames(in: each.bounds.rect)
      let panes = Dictionary(uniqueKeysWithValues: each.panes.map { (PaneID($0.key), $0.value.rect) })

      #expect(frames.panes == panes, "\(each.name)")
      #expect(frames.dividers.map(\.frame) == each.dividers.map(\.rect), "\(each.name)")
    }
  }

  @Test func changesGiveTheSameLayouts() throws {
    for each in rules.changes {
      let next = try each.change.apply(to: rules.workspace(each.layout), in: each.bounds.rect)

      guard let wanted = each.result else {
        #expect(next == nil, "\(each.name)")

        continue
      }

      let layout = try #require(next, "\(each.name)")

      #expect(matches(layout.root, wanted.root.node), "\(each.name)")
      #expect(layout.focused == wanted.focused, "\(each.name)")
      #expect(layout.maximized == wanted.maximized, "\(each.name)")
      #expect(layout.focusOrder == wanted.focusOrder, "\(each.name)")
    }
  }

  @Test func dividersStopAndSnapWhereTheWebsDo() throws {
    for each in rules.dividers {
      let divider = try rules.workspace(each.layout).frames(in: each.bounds.rect).dividers[each.divider]

      #expect(abs(divider.share(at: each.position, gap: PaneFrames.gap) - each.share) < 0.000_01, "\(each.name)")
    }

    for each in rules.snaps {
      let dividers = try rules.workspace(each.layout).frames(in: each.bounds.rect).dividers
      let landed = PaneSnap.settle(each.position, for: dividers[each.divider], among: dividers, gap: PaneFrames.gap)

      #expect(landed.position == each.settled && landed.snapped == each.snapped, "\(each.name)")
    }
  }

  @Test func theSamePaneIsBesideOnEachSide() throws {
    for each in rules.neighbors {
      let frames = try rules.workspace(each.layout).frames(in: each.bounds.rect)

      #expect(frames.neighbor(of: each.pane, each.side, recent: each.recent) == each.neighbor, "\(each.name)")
    }
  }

  @Test func aDragLandsWhereTheWebsDoes() throws {
    for each in rules.drops {
      let drop = try PaneDrop.find(
        at: CGPoint(x: each.point.x, y: each.point.y), in: rules.workspace(each.layout), bounds: each.bounds.rect)

      #expect(drop?.target == each.drop?.target.target, "\(each.name)")
      #expect(drop?.lit == each.drop?.lit.rect, "\(each.name)")
      #expect(drop?.full == each.drop?.full, "\(each.name)")
    }
  }

  @Test func theSameStoredLayoutsAreSound() throws {
    for each in rules.sound {
      #expect(try each.layout.workspace().sound == each.sound, "\(each.name)")
    }
  }
}
