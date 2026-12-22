import CoreGraphics
import Testing

@testable import VisorKit

struct SvgPathTests {
  @Test(.timeLimit(.minutes(1))) func drawsEveryFrameIconToItsEnd() {
    let grid = CGRect(x: 0, y: 0, width: 24, height: 24)

    for icon in FrameRules.server.icons {
      for d in icon.elements.compactMap({ $0.attrs["d"] }) {
        let bounds = SvgPath.path(d).boundingBoxOfPath

        #expect(grid.insetBy(dx: -0.01, dy: -0.01).contains(bounds), "\(icon.name): \(d)")
      }
    }
  }

  @Test func mirrorsTheLastControlPointInASmoothCurve() {
    #expect(SvgPath.path("M12 3q1 4 4 6.5t3 5.5") == SvgPath.path("M12 3Q13 7 16 9.5Q19 12 19 15"))
    #expect(SvgPath.path("M0 0c0 1 1 2 2 2s2 1 2 2") == SvgPath.path("M0 0C0 1 1 2 2 2C3 2 4 3 4 4"))
  }

  @Test(.timeLimit(.minutes(1)), arguments: ["M1 1L2 2 x 3", "M1 1L2 2 z 5 5", "M1 1L2 2 L", "M1 1L2 2 #"])
  func stopsAtWhatItCannotRead(_ d: String) {
    let path = SvgPath.path(d)

    #expect(path.boundingBoxOfPath == CGRect(x: 1, y: 1, width: 1, height: 1))
  }
}
