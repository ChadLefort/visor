import Testing

@testable import VisorKit

struct PaneTurnTests {
  private let frame = 1.0 / 60

  @Test func theOldTabStaysForAFrameAfterTheNewOneIsShown() {
    var turn = PaneTurn()

    #expect(turn.step(at: 0) == .waits)
    #expect(!turn.shown)
    #expect(turn.step(at: frame) == .shows)
    #expect(turn.shown)
    #expect(turn.step(at: frame * 2) == .ends)
  }

  @Test func theNewTabWaitsForEveryPageInIt() {
    var turn = PaneTurn()

    turn.expectPage()
    turn.expectPage()

    #expect(turn.step(at: 0) == .waits)
    #expect(turn.step(at: frame) == .waits)

    turn.pageDrew()

    #expect(turn.step(at: frame * 2) == .waits)

    turn.pageDrew()

    #expect(turn.step(at: frame * 3) == .shows)
  }

  @Test func aPageThatNeverDrawsHoldsTheTabOnlySoLong() {
    var turn = PaneTurn()

    turn.expectPage()

    #expect(turn.step(at: 10) == .waits)
    #expect(turn.step(at: 10 + PaneTurn.patience - frame) == .waits)
    #expect(turn.step(at: 10 + PaneTurn.patience) == .shows)
  }

  @Test func aTabWithAPaneThatIsOnScreenAlreadyIsShownAtOnce() {
    var turn = PaneTurn(shown: true)

    #expect(turn.step(at: 0) == .ends)
  }
}
