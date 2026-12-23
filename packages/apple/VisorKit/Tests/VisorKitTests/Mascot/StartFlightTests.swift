import CoreGraphics
import Testing

@testable import VisorKit

private let start = CGRect(x: 100, y: 300, width: 112, height: 112)

@Test func theEyeOnHomeSetsOffFromTheStartEyesPlaceAtItsSize() {
  let flight = StartFlight(from: start, to: CGRect(x: 0, y: 0, width: 224, height: 224))

  #expect(flight.scale == 0.5)
  #expect(flight.offset == CGSize(width: 44, height: 244))
}

@Test func theEyeStaysPutWithoutAStartEyeOrBeforeEitherHasASize() {
  let home = CGRect(x: 10, y: 10, width: 148, height: 148)
  let still = StartFlight(from: nil, to: home)

  #expect(still.scale == 1)
  #expect(still.offset == .zero)
  #expect(StartFlight(from: start, to: .zero) == still)
  #expect(StartFlight(from: .zero, to: home) == still)
}
