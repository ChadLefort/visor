import Testing

@testable import VisorKit

struct PanePaceTests {
  @Test func aPaneLaysOutAtOnceTheFirstTime() {
    #expect(PanePace().isReady(at: 0))
  }

  @Test func theNextLayoutWaitsUntilTheLastOneIsPaidBack() {
    var pace = PanePace()

    pace.laidOut(from: 10, to: 10.5)

    #expect(!pace.isReady(at: 10.5))
    #expect(!pace.isReady(at: 11.25))
    #expect(pace.isReady(at: 11.5))
  }

  @Test func aQuickLayoutAfterASlowOneWaitsOnlyForItself() {
    var pace = PanePace()

    pace.laidOut(from: 10, to: 10.5)
    pace.laidOut(from: 12, to: 12.125)

    #expect(!pace.isReady(at: 12.25))
    #expect(pace.isReady(at: 12.375))
  }
}
