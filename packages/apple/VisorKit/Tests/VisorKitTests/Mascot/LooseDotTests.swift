import Testing

@testable import VisorKit

private struct LooseDotCases: Decodable {
  struct Dot: Decodable, Equatable {
    let x: Int
    let y: Int
    let ink: LooseDot.Ink
    let strength: Double
  }

  let columns: Int
  let rows: Int
  let dots: [Dot]
}

@Test func theLooseDotsSitWhereTheWebPutsThem() throws {
  let cases: LooseDotCases = try sharedFixture("packages/brand/src/dither/loose-dots.fixtures.json")
  var dots: [LooseDotCases.Dot] = []

  for y in 0..<cases.rows {
    for x in 0..<cases.columns {
      guard let dot = LooseDot(x, y) else { continue }

      dots.append(LooseDotCases.Dot(x: x, y: y, ink: dot.ink, strength: dot.strength))
    }
  }

  #expect(dots == cases.dots)
}
