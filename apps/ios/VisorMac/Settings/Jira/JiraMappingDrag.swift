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

struct MappingLanesLayout: Layout {
  let spacing: CGFloat
  let minHeight: CGFloat

  private struct Row {
    var lanes: [(index: Int, span: Int)] = []
    var isHeading = false

    var used: Int { lanes.reduce(0) { $0 + $1.span } }
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? 800
    let rows = rows(of: subviews, in: width)
    let heights = rows.map { height(of: $0, subviews, in: width) }

    return CGSize(width: width, height: heights.reduce(0, +) + spacing * CGFloat(max(0, rows.count - 1)))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    var y = bounds.minY

    for row in rows(of: subviews, in: bounds.width) {
      let height = height(of: row, subviews, in: bounds.width)
      var x = bounds.minX

      for lane in row.lanes {
        let width = laneWidth(lane.span, in: bounds.width)

        subviews[lane.index].place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: width, height: height))
        x += width + spacing
      }

      y += height + spacing
    }
  }

  private func columns(in width: CGFloat) -> Int { width < 640 ? 3 : 5 }

  private func rows(of subviews: Subviews, in width: CGFloat) -> [Row] {
    let columns = columns(in: width)
    var rows = [Row()]

    for index in subviews.indices {
      let place = subviews[index][LanePlace.self]
      let span = min(place.span, columns)

      if let last = rows.last, last.isHeading || place.isHeading || last.used + span > columns { rows.append(Row()) }

      rows[rows.count - 1].lanes.append((index, span))
      rows[rows.count - 1].isHeading = place.isHeading
    }

    return rows.filter { !$0.lanes.isEmpty }.map { row in
      var row = row

      if !row.isHeading { row.lanes[row.lanes.count - 1].span += columns - row.used }

      return row
    }
  }

  private func height(of row: Row, _ subviews: Subviews, in width: CGFloat) -> CGFloat {
    row.lanes.reduce(row.isHeading ? 0 : minHeight) { tallest, lane in
      let proposal = ProposedViewSize(width: laneWidth(lane.span, in: width), height: nil)

      return max(tallest, subviews[lane.index].sizeThatFits(proposal).height)
    }
  }

  private func laneWidth(_ span: Int, in width: CGFloat) -> CGFloat {
    let columns = CGFloat(columns(in: width))
    let column = max(0, (width - spacing * (columns - 1)) / columns)

    return column * CGFloat(span) + spacing * CGFloat(span - 1)
  }
}

nonisolated struct LanePlace: LayoutValueKey {
  var span = 1
  var isHeading = false

  static let defaultValue = LanePlace()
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
