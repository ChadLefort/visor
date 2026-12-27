import SwiftUI

enum StepMark {
  enum Sign {
    case dot
    case number(Int)
    case symbol(String)
  }

  case done
  case skipped
  case waiting(Int)
  case current(Color, Sign)
}

struct StepRow<Step: Identifiable, Head: View, Badge: View>: View {
  let steps: [Step]
  let current: Step.ID?
  let finished: (Step) -> Bool
  // oxlint-disable-next-line visor/comments -- SwiftUI's ViewThatFits goes by a view's least width
  /// Off, the row keeps its least width, so `ViewThatFits` can pass over it for a shorter one.
  var scrolls = true
  @ViewBuilder let head: (Int, Step) -> Head
  @ViewBuilder let badge: (Step) -> Badge
  @State private var room: CGFloat = 0

  private static var inset: CGFloat { Space.xxs }

  var body: some View {
    if scrolls { scrolling } else { strip(fill: nil) }
  }

  private func strip(fill: CGFloat?) -> some View {
    StepStrip(fill: fill, spacing: Space.xs) {
      ForEach(Array(steps.enumerated()), id: \.element.id) { index, step in
        head(index, step).fixedSize().id(step.id)
        badge(step).layoutValue(key: StepRole.self, value: .badge)

        if index < steps.count - 1 {
          Rectangle()
            .fill(finished(step) ? Palette.accent.opacity(0.4) : Palette.text.opacity(0.14))
            .frame(height: 1)
            .layoutValue(key: StepRole.self, value: .connector)
        }
      }
    }
  }

  private var scrolling: some View {
    ScrollViewReader { reader in
      ScrollView(.horizontal) {
        strip(fill: room - Self.inset * 2).padding(Self.inset)
      }
      .scrollIndicators(.never)
      .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
      .scrollEdgeFades(.horizontal)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        room = $0
      }
      .onChange(of: room) { show(current, in: reader) }
      .onChange(of: current) { _, next in show(next, in: reader) }
      .padding(.horizontal, -Self.inset)
    }
  }

  private func show(_ step: Step.ID?, in reader: ScrollViewProxy) {
    if let step { reader.scrollTo(step, anchor: .center) }
  }
}

struct StepMarker: View {
  nonisolated static let side: CGFloat = 22
  let mark: StepMark

  var body: some View {
    ZStack {
      switch mark {
      case .done:
        Circle().fill(Palette.accent.opacity(0.06))
        Circle().strokeBorder(Palette.accent.opacity(0.4))
        Image(systemName: "checkmark").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.accent)
      case .skipped:
        Circle().strokeBorder(Palette.dim, style: StrokeStyle(lineWidth: 1, dash: [2.5, 2.5]))
        Image(systemName: "minus").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.muted)
      case .waiting(let number):
        Circle().strokeBorder(Palette.text.opacity(0.14))
        Text("\(number)").font(.mono(.tag)).foregroundStyle(Palette.dim)
      case .current(let tint, let sign):
        Circle().strokeBorder(tint)
        Self.shown(sign).foregroundStyle(tint)
      }
    }
    .frame(width: Self.side, height: Self.side)
    .overlay {
      if case .current(let tint, _) = mark { Circle().strokeBorder(tint).padding(-3) }
    }
  }

  @ViewBuilder private static func shown(_ sign: StepMark.Sign) -> some View {
    switch sign {
    case .dot: Circle().frame(width: 6, height: 6)
    case .number(let number): Text("\(number)").font(.mono(.tag)).fontWeight(.semibold)
    case .symbol(let name): Image(systemName: name).font(.system(size: 9, weight: .bold))
    }
  }
}

nonisolated private enum StepRole {
  case head
  case badge
  case connector
}

nonisolated extension StepRole: LayoutValueKey {
  static let defaultValue = StepRole.head
}

// oxlint-disable-next-line visor/comments -- mirrors the desktop's flex: 1 1 auto stage grid in lifecycle.css
/// Lays steps out as the web's stage bar does: each step's name, then a connector, with any badge under the name
/// spanning the connector, so connectors share the spare width equally and a badge never widens its name.
private struct StepStrip: PlainLayout {
  let fill: CGFloat?
  let spacing: CGFloat

  private struct Step {
    var head: LayoutSubview
    var badge: LayoutSubview?
    var connector: LayoutSubview?
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let steps = Self.steps(subviews)

    return CGSize(width: max(fill ?? proposal.width ?? 0, least(steps)), height: height(steps))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let steps = Self.steps(subviews)
    let joined = steps.filter { $0.connector != nil }.count
    let share = joined == 0 ? 0 : max(bounds.width - least(steps), 0) / CGFloat(joined)
    var x = bounds.minX

    for step in steps {
      let head = step.head.sizeThatFits(.unspecified)

      step.head.place(at: CGPoint(x: x, y: bounds.minY), proposal: ProposedViewSize(head))
      step.badge?.place(
        at: CGPoint(x: x + StepMarker.side + spacing, y: bounds.minY + head.height + spacing / 2),
        proposal: .unspecified)

      let width = basis(step) + (step.connector == nil ? 0 : share)

      if let connector = step.connector {
        let from = x + head.width + spacing / 2

        connector.place(
          at: CGPoint(x: from, y: bounds.minY + StepMarker.side / 2), anchor: .leading,
          proposal: ProposedViewSize(width: max(x + width - from, 0), height: 1))
      }

      x += width + spacing
    }
  }

  private static func steps(_ subviews: Subviews) -> [Step] {
    subviews.reduce(into: []) { steps, view in
      switch view[StepRole.self] {
      case .head: steps.append(Step(head: view))
      case .badge: steps[steps.count - 1].badge = view
      case .connector: steps[steps.count - 1].connector = view
      }
    }
  }

  private func basis(_ step: Step) -> CGFloat {
    let head = step.head.sizeThatFits(.unspecified).width + (step.connector == nil ? 0 : spacing / 2 + spacing * 2)
    let badge = step.badge.map { StepMarker.side + spacing + $0.sizeThatFits(.unspecified).width } ?? 0

    return max(head, badge)
  }

  private func least(_ steps: [Step]) -> CGFloat {
    steps.map(basis).reduce(0, +) + spacing * CGFloat(max(steps.count - 1, 0))
  }

  private func height(_ steps: [Step]) -> CGFloat {
    let head = steps.map { $0.head.sizeThatFits(.unspecified).height }.max() ?? 0
    let badge = steps.compactMap { $0.badge?.sizeThatFits(.unspecified).height }.filter { $0 > 0 }.max()

    return head + (badge.map { spacing / 2 + $0 } ?? 0)
  }
}
