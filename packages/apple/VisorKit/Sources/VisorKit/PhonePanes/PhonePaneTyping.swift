import CoreGraphics

extension PhonePaneFrames {
  private static let margin = 8.0
  private static let strip = 114.0
  private static let leastStrip = 44.0
  private static let leastTyped = 260.0

  public func typing(in pane: PaneID, above keyboardTop: Double, window: PhoneWindow) -> PhonePaneFrames {
    guard !gaps.isEmpty, let typed = panes[pane]?.frame else { return self }

    let bottom = keyboardTop - Self.margin
    var next = self

    guard let divider = gaps.map(\.divider).first(where: { $0.axis == .column && $0.frame.spans(typed) })?.frame else {
      next.panes[pane]?.frame.size.height = min(typed.maxY, bottom) - typed.minY

      return next
    }

    let above = typed.minY < divider.minY
    let top = above ? typed.minY : top(under: divider, bottom: bottom, window: window)

    next.gaps.removeAll { divider.sharesWidth(with: $0.divider.frame) }
    next.panes = panes.mapValues { place in
      guard place.visible, divider.sharesWidth(with: place.frame) else { return place }

      var place = place

      place.clear.top = 0
      place.clear.bottom = 0

      if (place.frame.minY < divider.minY) == above {
        place.frame.origin.y = top
        place.frame.size.height = bottom - top
      } else if above || top == 0 {
        place.visible = false
      } else {
        place.frame.origin.y += top - divider.maxY
      }

      return place
    }

    return next.belowClock(in: window)
  }

  private func top(under divider: CGRect, bottom: Double, window: PhoneWindow) -> Double {
    let strip = min(window.top + Self.strip, divider.minY, bottom - divider.height - Self.leastTyped)

    return strip - window.top < Self.leastStrip ? 0 : strip + divider.height
  }
}

extension CGRect {
  fileprivate func spans(_ other: CGRect) -> Bool { minX <= other.minX && maxX >= other.maxX }

  fileprivate func sharesWidth(with other: CGRect) -> Bool { minX < other.maxX && maxX > other.minX }
}
