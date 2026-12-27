import CoreGraphics
import Testing

@testable import VisorKit

struct RexSharedLayoutTests {
  private struct Fixtures: Decodable {
    struct Move: Decodable {
      let recent: [String]
      let side: String?
      let edge: String?
      let to: String?
    }

    struct Case: Decodable {
      let about: String
      let number: Int
      let window: RexSessions.Window
      let name: String
      let count: String
      let programs: [String]
      let frames: [String: [Double]]
      let moves: [Move]
      let entries: [Move]
    }

    let room: [Double]
    let gap: Double
    let labels: [String: String]
    let cases: [Case]
  }

  private let fixtures: Fixtures

  init() throws { fixtures = try sharedFixture("packages/shared/src/rex/rex-layout.fixtures.json") }

  private func rect(_ sides: [Double]) -> CGRect {
    CGRect(x: sides[0], y: sides[1], width: sides[2], height: sides[3])
  }

  private func side(_ name: String?) throws -> PaneSide { try #require(name.flatMap(PaneSide.init(rawValue:))) }

  @Test func everyWindowIsLaidOutAndNamedAsOnTheWeb() {
    for example in fixtures.cases {
      let window = example.window

      #expect(
        window.resolvedFrames(in: rect(fixtures.room), gap: fixtures.gap) == example.frames.mapValues(rect),
        "\(example.about)")
      #expect(window.name(example.number) == example.name, "\(example.about)")
      #expect(window.paneCount == example.count, "\(example.about)")
      #expect(window.runningPrograms == example.programs, "\(example.about)")
    }
  }

  @Test func theKeysMoveThroughAWindowAsOnTheWeb() throws {
    for example in fixtures.cases {
      let window = example.window

      for move in example.moves {
        let from = try #require(move.recent.first ?? window.shown)

        #expect(window.neighbor(of: from, try side(move.side), recent: move.recent) == move.to, "\(example.about)")
      }

      for entry in example.entries {
        #expect(window.entryPane(from: try side(entry.edge), recent: entry.recent) == entry.to, "\(example.about)")
      }
    }
  }

  @Test func aStatusReadsAsOnTheWeb() {
    let labels = RexStatus.allCases.compactMap { status in status.label.map { (status.rawValue, $0) } }

    #expect(Dictionary(uniqueKeysWithValues: labels) == fixtures.labels)
  }
}
