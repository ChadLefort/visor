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
