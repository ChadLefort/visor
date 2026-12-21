import CoreGraphics
import Foundation
import Testing

@testable import VisorKit

struct PaneDropTests {
  private let chat = PaneID("chat")
  private let todos = PaneID("todos")
  private let board = CGRect(x: 0, y: 0, width: 1348, height: 816)

  private var dragBoard: PaneWorkspace {
    let root = PaneNode.split(axis: .row, children: [.leaf(chat), .leaf(todos)], shares: [760.0 / 1340, 580.0 / 1340])

    return PaneWorkspace(name: "Morning", root: root, focused: chat) ?? PaneWorkspace(name: "Morning", pane: chat)
  }

  @Test func theLowerBandOfAPanePutsTheDropBelowIt() throws {
    let drop = try #require(PaneDrop.find(at: CGPoint(x: 1058, y: 700), in: dragBoard, bounds: board))

    #expect(drop.target == .beside(todos, .down))
    #expect(drop.lit == CGRect(x: 768, y: 412, width: 580, height: 404))
    #expect(drop.dimmed == CGRect(x: 768, y: 0, width: 580, height: 404))
  }

  @Test func theMiddleOfAPaneTakesTheDropInItsPlace() throws {
    let drop = try #require(PaneDrop.find(at: CGPoint(x: 1058, y: 400), in: dragBoard, bounds: board))

    #expect(drop.target == .onto(todos))
    #expect(drop.lit == CGRect(x: 768, y: 0, width: 580, height: 816))
    #expect(drop.dimmed == nil)
  }

  @Test func inACornerTheNearerEdgeWins() throws {
    let nearLeft = try #require(PaneDrop.find(at: CGPoint(x: 40, y: 110), in: dragBoard, bounds: board))
    let nearTop = try #require(PaneDrop.find(at: CGPoint(x: 880, y: 40), in: dragBoard, bounds: board))

    #expect(nearLeft.target == .beside(chat, .left))
    #expect(nearTop.target == .beside(todos, .up))
  }

  @Test func anOuterEdgeTakesTheWholeSide() throws {
    let drop = try #require(PaneDrop.find(at: CGPoint(x: 600, y: 806), in: dragBoard, bounds: board))

    #expect(drop.target == .along(.down))
    #expect(drop.lit == CGRect(x: 0, y: 547, width: 1348, height: 269))
  }

  @Test func aNewColumnJoinsARowAtItsEnd() throws {
    let new = PaneID("new")
    let split = try #require(dragBoard.splittingRoot(.right, new: new, in: board.insetBy(dx: -400, dy: 0)))

    #expect(split.panes == [chat, todos, new])
    #expect(split.focused == new)

    guard case .split(.row, _, let shares) = split.root else {
      Issue.record("the root is still one row")
      return
    }

    #expect(abs(shares[2] - 1.0 / 3) < 0.000_01)
    #expect(abs(shares[0] / shares[1] - 760.0 / 580) < 0.000_1)
  }

  @Test func anEdgeWithNoRoomForAPaneLeavesThePaneItself() throws {
    let narrow = CGRect(x: 0, y: 0, width: 700, height: 816)
    let drop = try #require(PaneDrop.find(at: CGPoint(x: 60, y: 400), in: dragBoard, bounds: narrow))

    #expect(drop.target == .onto(chat))
    #expect(!drop.full)
  }

  @Test func atThePaneLimitEveryEdgeIsThePaneItself() throws {
    var full = PaneWorkspace(name: "Full", pane: chat)
    let wall = CGRect(x: 0, y: 0, width: 6000, height: 4000)

    for _ in 1..<PaneLimits.shared.panes {
      full = try #require(full.splittingRoot(.right, new: PaneID(), in: wall))
    }

    let drop = try #require(PaneDrop.find(at: CGPoint(x: 3000, y: 3900), in: full, bounds: wall))

    #expect(drop.full)
    #expect(drop.lit.height == 4000)
  }

  @Test func aMaximizedPaneTakesTheDropWhole() throws {
    var zoomed = dragBoard

    zoomed.toggleMaximized(todos)

    let drop = try #require(PaneDrop.find(at: CGPoint(x: 20, y: 400), in: zoomed, bounds: board))

    #expect(drop.target == .onto(todos))
    #expect(drop.lit == board)
  }

  @Test func outsideTheLayoutThereIsNoLanding() {
    #expect(PaneDrop.find(at: CGPoint(x: -4, y: 400), in: dragBoard, bounds: board) == nil)
  }

  @Test func indexedLookupMatchesDirectFindAcrossZones() {
    let points = [
      CGPoint(x: 1058, y: 700),
      CGPoint(x: 1058, y: 400),
      CGPoint(x: 40, y: 110),
      CGPoint(x: 880, y: 40),
      CGPoint(x: 600, y: 806),
      CGPoint(x: 10, y: 400),
      CGPoint(x: 1340, y: 400),
      CGPoint(x: -4, y: 400),
    ]

    var index = PaneDropIndex(workspace: dragBoard, bounds: board)

    for _ in 0..<2 {
      for point in points {
        #expect(index.find(at: point) == PaneDrop.find(at: point, in: dragBoard, bounds: board))
      }
    }

    var zoomed = dragBoard

    zoomed.toggleMaximized(todos)

    var zoomedIndex = PaneDropIndex(workspace: zoomed, bounds: board)

    for point in points {
      #expect(zoomedIndex.find(at: point) == PaneDrop.find(at: point, in: zoomed, bounds: board))
    }
  }
}
