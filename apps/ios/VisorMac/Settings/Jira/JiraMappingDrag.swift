import SwiftUI
import VisorKit

@MainActor
@Observable
final class JiraStatusDrag {
  let space = UUID()
  private(set) var active: JiraMappingCard?
  private(set) var pointer = CGPoint.zero
  private(set) var hoveredLane: String?
  private(set) var cardSize = CGSize(width: 170, height: 34)
  @ObservationIgnored var laneFrames: [String: CGRect] = [:]
  @ObservationIgnored var cardFrames: [String: CGRect] = [:]
  @ObservationIgnored private var grabOffset = CGPoint.zero
  @ObservationIgnored private var cancelled = false

  var isDragging: Bool { active != nil }

  var previewCenter: CGPoint {
    CGPoint(
      x: pointer.x - grabOffset.x + cardSize.width / 2,
      y: pointer.y - grabOffset.y + cardSize.height / 2
    )
  }

  func update(card: JiraMappingCard, value: DragGesture.Value) {
    guard !cancelled else { return }

    if active == nil {
      active = card

      if let frame = cardFrames[card.id], frame.width > 0, frame.height > 0 {
        cardSize = frame.size
        grabOffset = CGPoint(
          x: value.startLocation.x - frame.minX,
          y: value.startLocation.y - frame.minY
        )
      } else {
        cardSize = CGSize(width: 170, height: 34)
        grabOffset = CGPoint(x: cardSize.width / 2, y: cardSize.height / 2)
      }
    }

    guard active?.id == card.id else { return }

    pointer = value.location

    let next = lane(at: value.location)

    if next != hoveredLane {
      hoveredLane = next

      if next != nil { Haptics.alignment() }
    }
  }

  func commit(at location: CGPoint? = nil) -> (id: String, place: String)? {
    defer { cancelled = false }

    guard let card = active else { return nil }

    let target = location.flatMap(lane(at:)) ?? hoveredLane

    active = nil
    hoveredLane = nil

    guard let target, target != card.place else { return nil }

    return (card.id, target)
  }

  func cancel() {
    guard active != nil else { return }

    cancelled = true
    active = nil
    hoveredLane = nil
  }

  func clearCancelled() {
    cancelled = false
  }

  private func lane(at point: CGPoint) -> String? {
    laneFrames.first { $0.value.contains(point) }?.key
  }
}

struct UniformColumnsLayout: Layout {
  let columns: Int
  let spacing: CGFloat
  let minHeight: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? 800
    let colWidth = columnWidth(in: width)
    let height = rowHeight(subviews: subviews, colWidth: colWidth)

    return CGSize(width: width, height: height)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let colWidth = columnWidth(in: bounds.width)
    let height = rowHeight(subviews: subviews, colWidth: colWidth)

    for (index, subview) in subviews.enumerated() {
      let x = bounds.minX + CGFloat(index) * (colWidth + spacing)

      subview.place(
        at: CGPoint(x: x, y: bounds.minY),
        proposal: ProposedViewSize(width: colWidth, height: height)
      )
    }
  }

  private func columnWidth(in total: CGFloat) -> CGFloat {
    let count = max(columns, 1)

    return max(0, (total - spacing * CGFloat(count - 1)) / CGFloat(count))
  }

  private func rowHeight(subviews: Subviews, colWidth: CGFloat) -> CGFloat {
    subviews.reduce(minHeight) { tallest, subview in
      max(tallest, subview.sizeThatFits(ProposedViewSize(width: colWidth, height: nil)).height)
    }
  }
}

struct EndsLanesLayout: Layout {
  let spacing: CGFloat
  let minHeight: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    guard subviews.count == 5 else { return .zero }

    let width = proposal.width ?? 800
    let col = columnWidth(in: width)
    let headerHeight = subviews[0].sizeThatFits(ProposedViewSize(width: col * 3 + spacing * 2, height: nil)).height
    let laneHeight = maxLaneHeight(subviews: subviews, col: col)

    return CGSize(width: width, height: headerHeight + spacing + laneHeight)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    guard subviews.count == 5 else { return }

    let col = columnWidth(in: bounds.width)
    let leftGroupWidth = col * 3 + spacing * 2
    let ignoredWidth = col * 2 + spacing
    let headerHeight = subviews[0].sizeThatFits(ProposedViewSize(width: leftGroupWidth, height: nil)).height
    let laneHeight = maxLaneHeight(subviews: subviews, col: col)
    let laneY = bounds.minY + headerHeight + spacing

    subviews[0].place(
      at: CGPoint(x: bounds.minX, y: bounds.minY),
      proposal: ProposedViewSize(width: leftGroupWidth, height: headerHeight)
    )

    for index in 0..<3 {
      let x = bounds.minX + CGFloat(index) * (col + spacing)

      subviews[index + 1].place(
        at: CGPoint(x: x, y: laneY),
        proposal: ProposedViewSize(width: col, height: laneHeight)
      )
    }

    subviews[4].place(
      at: CGPoint(x: bounds.minX + 3 * (col + spacing), y: laneY),
      proposal: ProposedViewSize(width: ignoredWidth, height: laneHeight)
    )
  }

  private func columnWidth(in total: CGFloat) -> CGFloat {
    max(0, (total - spacing * 4) / 5)
  }

  private func maxLaneHeight(subviews: Subviews, col: CGFloat) -> CGFloat {
    let ignoredWidth = col * 2 + spacing
    var tallest = minHeight

    for index in 1...3 {
      tallest = max(tallest, subviews[index].sizeThatFits(ProposedViewSize(width: col, height: nil)).height)
    }

    tallest = max(tallest, subviews[4].sizeThatFits(ProposedViewSize(width: ignoredWidth, height: nil)).height)

    return tallest
  }
}

struct JiraStatusGrip: View {
  let color: Color

  var body: some View {
    VStack(spacing: 2) {
      ForEach(0..<3, id: \.self) { _ in
        HStack(spacing: 2) {
          Circle().frame(width: 2.2, height: 2.2)
          Circle().frame(width: 2.2, height: 2.2)
        }
      }
    }
    .foregroundStyle(color)
    .frame(width: 10, height: 14)
    .accessibilityHidden(true)
  }
}

struct JiraStageDot: View {
  let place: String

  var body: some View {
    Group {
      if place == "approved" {
        Image(systemName: "checkmark")
          .font(.system(size: 11, weight: .heavy))
          .foregroundStyle(Palette.stage(place))
          .frame(width: 11, height: 11)
      } else if place == "ignore" {
        Circle()
          .strokeBorder(Palette.dim, lineWidth: 1.5)
          .frame(width: 7, height: 7)
      } else {
        Circle()
          .fill(Palette.stage(place))
          .frame(width: 7, height: 7)
      }
    }
    .accessibilityHidden(true)
  }
}

struct JiraOptionalTag: View {
  var body: some View {
    Text("Optional")
      .font(.mono(10, weight: .medium))
      .foregroundStyle(Palette.dim)
      .padding(.horizontal, 5.5)
      .frame(height: 17)
      .background(Palette.panelLight, in: .capsule)
      .fixedSize()
  }
}
