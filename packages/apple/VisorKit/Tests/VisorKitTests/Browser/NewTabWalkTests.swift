import CoreGraphics
import Testing

@testable import VisorKit

struct NewTabWalkTests {
  private struct Cases: Decodable {
    struct Walk: Decodable {
      let frames: [Frame]
      let steps: [Step]
    }
    struct Frame: Decodable {
      let name: String
      let x, y, width, height: CGFloat
    }
    struct Step: Decodable {
      let from, step: String
      let to: String?
    }

    let walk: Walk
  }

  private static let steps: [String: NewTabWalk.Step] = ["up": .up, "down": .down, "left": .left, "right": .right]

  @Test func eachArrowReachesTheSharedCasesTile() throws {
    let walk = try sharedFixture("packages/shared/src/browser/new-tab.fixtures.json", as: Cases.self).walk
    let frames = Dictionary(
      uniqueKeysWithValues: walk.frames.map {
        ($0.name, CGRect(x: $0.x, y: $0.y, width: $0.width, height: $0.height))
      })

    for each in walk.steps {
      let step = try #require(Self.steps[each.step])

      #expect(NewTabWalk.next(from: each.from, step, frames: frames) == each.to, "\(each.step) from \(each.from)")
    }
  }
}
