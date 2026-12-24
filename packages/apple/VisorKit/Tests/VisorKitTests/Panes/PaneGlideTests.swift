import Testing

@testable import VisorKit

struct PaneGlideTests {
  private let frame = 1.0 / 60

  @Test func theFirstFrameIsAlreadyUnderWay() {
    var glide = PaneGlide()

    glide.advance(from: 10, to: 10 + frame)

    #expect(abs(glide.elapsed - frame) < 0.0001)
  }

  @Test func framesOnTimeAndOneMissedFrameKeepRealTime() {
    var glide = PaneGlide()

    glide.advance(from: 10, to: 10 + frame)
    glide.advance(from: 10 + frame, to: 10 + frame * 2)
    glide.advance(from: 10 + frame * 3, to: 10 + frame * 4)

    #expect(abs(glide.elapsed - frame * 4) < 0.0001)
  }

  @Test func aHangMakesTheGlideLongerInsteadOfSkippingIt() {
    var glide = PaneGlide()

    glide.advance(from: 10, to: 10 + frame)
    glide.advance(from: 10.2, to: 10.2 + frame)

    #expect(abs(glide.elapsed - frame - PaneGlide.longestStep) < 0.0001)
  }
}
