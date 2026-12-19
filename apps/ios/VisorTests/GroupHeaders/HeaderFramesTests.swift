import CoreGraphics
import Testing

@testable import Visor

@MainActor
struct HeaderFramesTests {
  @Test func aHeaderThatComesBackUnmovedStillTakesDrops() {
    let frames = HeaderFrames()
    let inside = CGPoint(x: 20, y: 20)

    frames.set("/work/visor", CGRect(x: 0, y: 0, width: 300, height: 44))
    frames.hide("/work/visor")
    #expect(frames.id(at: inside) == nil)

    frames.show("/work/visor")
    #expect(frames.id(at: inside) == "/work/visor")
  }

  @Test func overlappingLandingsPickTheNearestHeader() {
    let frames = HeaderFrames()

    frames.set("upper", CGRect(x: 0, y: 0, width: 300, height: 60))
    frames.set("lower", CGRect(x: 0, y: 40, width: 300, height: 60))

    #expect(frames.id(at: CGPoint(x: 20, y: 45)) == "upper")
    #expect(frames.id(at: CGPoint(x: 20, y: 58)) == "lower")
  }
}
