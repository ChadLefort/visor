public struct WindowOpacity: Decodable, Sendable {
  let min: Double
  let max: Double

  public static var range: ClosedRange<Double> {
    let bounds = Contract.shared.windowOpacity

    return bounds.min...bounds.max
  }
}
