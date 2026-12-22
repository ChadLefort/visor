import Testing

@testable import VisorKit

struct VimReachTests {
  @Test func aHeldKeyScrollsAsFarAsItsRepeatsWould() {
    for motion in [VimMotion.down, .up, .halfDown, .halfUp] {
      #expect(motion.reachPerSecond(every: 0.125) == motion.reach(8))
    }
  }

  @Test func onlyLinesAndHalfPagesGlide() {
    #expect(VimMotion.allCases.filter { $0.reachPerSecond(every: 0.125) != nil } == [.down, .up, .halfDown, .halfUp])
  }
}
