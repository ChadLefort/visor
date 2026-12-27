import CoreGraphics

public struct PhoneFold: Equatable, Sendable {
  public var middle: Double
  public var clearance: Double
  public var bent: Bool

  public init(middle: Double, clearance: Double, bent: Bool) {
    self.middle = middle
    self.clearance = clearance
    self.bent = bent
  }
}

public struct PhoneWindow: Equatable, Sendable {
  private static let leastColumn = 60.0
  private static let columnMargin = 3.0
  private static let side = 16.0
  private static let thrown = 48.0

  public var size: CGSize
  public var top, leading, bottom, trailing: Double
  public var fold: PhoneFold?

  public init(
    size: CGSize = .zero, top: Double = 0, leading: Double = 0, bottom: Double = 0, trailing: Double = 0,
    fold: PhoneFold? = nil
  ) {
    self.size = size
    self.top = top
    self.leading = leading
    self.bottom = bottom
    self.trailing = trailing
    self.fold = fold
  }

  public var isWide: Bool { size.width > size.height }

  public var most: Int { fold == nil ? PaneLimits.shared.phonePanes : PaneLimits.shared.foldablePanes }

  public var column: CGRect? {
    if trailing >= Self.leastColumn {
      let width = trailing - Self.columnMargin

      return CGRect(x: size.width - width, y: 0, width: width, height: size.height)
    }

    return leading >= Self.leastColumn
      ? CGRect(x: 0, y: 0, width: leading - Self.columnMargin, height: size.height) : nil
  }

  public var area: CGRect {
    let whole = CGRect(origin: .zero, size: size)

    guard let column else { return whole }

    let taken = column.width + PhonePaneLayout.gap

    return CGRect(x: column.minX > 0 ? 0 : taken, y: 0, width: whole.width - taken, height: whole.height)
  }

  func loses(_ point: CGPoint, heading: CGPoint) -> Bool {
    if area.past(point) > -Self.side { return true }

    let sideways = abs(heading.x - point.x) > 2 * abs(heading.y - point.y)

    return sideways && area.past(heading) > Self.thrown
  }
}

extension CGRect {
  func past(_ point: CGPoint) -> Double { max(minX - point.x, point.x - maxX) }
}
