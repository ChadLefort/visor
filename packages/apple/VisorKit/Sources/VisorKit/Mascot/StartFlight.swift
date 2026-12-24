import CoreGraphics

public struct StartFlight: Equatable, Sendable {
  public let scale: CGFloat
  public let offset: CGSize

  public init(from start: CGRect?, to home: CGRect) {
    guard let start, start.width > 0, home.width > 0 else {
      scale = 1
      offset = .zero
      return
    }

    scale = start.width / home.width
    offset = CGSize(width: start.midX - home.midX, height: start.midY - home.midY)
  }
}
