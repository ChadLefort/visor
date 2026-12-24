import Testing

@testable import VisorKit

struct PanePaceTests {
  private let page = PaneID()
  private let other = PaneID()

  @Test func aPaneLaysOutAtOnceTheFirstTime() {
    #expect(PanePace().mayLayOut(at: 0))
  }

  @Test func everyPaneWaitsUntilTheLastLayoutIsPaidBack() {
    var pace = PanePace()

    pace.laidOut(page, from: 10, to: 10.03125)

    #expect(!pace.mayLayOut(at: 10.0625))
    #expect(pace.mayLayOut(at: 10.09375))
  }

  @Test func thePaneThatWaitedLongestIsNext() {
    var pace = PanePace()

    pace.laidOut(page, from: 10, to: 10.03125)

    #expect(pace.lastLayout(of: other) < pace.lastLayout(of: page))
  }
}
