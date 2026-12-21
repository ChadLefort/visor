import SwiftUI
import VisorKit

struct StageBar: View {
  let ticket: Ticket
  @State private var room: CGFloat = 0
  @State private var edges = StageEdges()

  var body: some View {
    let steps = ticket.stageSteps

    ScrollViewReader { reader in
      ScrollView(.horizontal) {
        StageStrip(fill: room, spacing: Space.xs) {
          ForEach(Array(steps.enumerated()), id: \.element.id) { index, step in
            StageHead(step: step, number: index + 1, ticket: ticket).id(step.id)
            StageBadge(step: step, ticket: ticket).layoutValue(key: StageRole.self, value: .badge)

            if index < steps.count - 1 { connector(after: step).layoutValue(key: StageRole.self, value: .connector) }
          }
        }
        .padding(.vertical, Space.xxs)
      }
      .scrollIndicators(.never)
      .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
      .onScrollGeometryChange(for: StageEdges.self) {
        StageEdges($0)
      } action: { _, now in
        edges = now
      }
      .mask { StageFade(edges: edges) }
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        room = $0
      }
      .onChange(of: room) {
        if let current = steps.first(where: \.isCurrent) { reader.scrollTo(current.id, anchor: .center) }
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Stage \(ticket.stageName)")
  }

  private func connector(after step: StageStep) -> some View {
    Rectangle()
      .fill(step.finished ? Palette.accent.opacity(0.4) : Palette.text.opacity(0.14))
      .frame(height: 1)
  }
}

private struct StageEdges: Equatable {
  var leading = false
  var trailing = false

  init() {}

  init(_ scroll: ScrollGeometry) {
    leading = scroll.contentOffset.x > 1
    trailing = scroll.contentSize.width - scroll.contentOffset.x - scroll.containerSize.width > 1
  }
}

private struct StageFade: View {
  let edges: StageEdges

  var body: some View {
    HStack(spacing: 0) {
      LinearGradient(colors: [edges.leading ? .clear : .black, .black], startPoint: .leading, endPoint: .trailing)
        .frame(width: Space.xl)
      Color.black
      LinearGradient(colors: [.black, edges.trailing ? .clear : .black], startPoint: .leading, endPoint: .trailing)
        .frame(width: Space.xl)
    }
  }
}

nonisolated private enum StageRole {
  case head
  case badge
  case connector
}

nonisolated extension StageRole: LayoutValueKey {
  static let defaultValue = StageRole.head
}

// oxlint-disable-next-line visor/comments -- mirrors the desktop's flex: 1 1 auto stage grid in lifecycle.css
/// Lays stages out as the desktop does: each stage's name, then a connector, with any badge under the name
/// spanning the connector, so connectors share the spare width equally and a badge never widens its name.
private struct StageStrip: Layout {
  let fill: CGFloat
  let spacing: CGFloat

  private struct Step {
    var head: LayoutSubview
    var badge: LayoutSubview?
    var connector: LayoutSubview?
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let steps = Self.steps(subviews)

    return CGSize(width: max(fill, least(steps)), height: height(steps))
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
        at: CGPoint(x: x + StageMarker.side + spacing, y: bounds.minY + head.height + spacing / 2),
        proposal: .unspecified)

      let width = basis(step) + (step.connector == nil ? 0 : share)

      if let connector = step.connector {
        let from = x + head.width + spacing / 2

        connector.place(
          at: CGPoint(x: from, y: bounds.minY + StageMarker.side / 2), anchor: .leading,
          proposal: ProposedViewSize(width: max(x + width - from, 0), height: 1))
      }

      x += width + spacing
    }
  }

  private static func steps(_ subviews: Subviews) -> [Step] {
    subviews.reduce(into: []) { steps, view in
      switch view[StageRole.self] {
      case .head: steps.append(Step(head: view))
      case .badge: steps[steps.count - 1].badge = view
      case .connector: steps[steps.count - 1].connector = view
      }
    }
  }

  private func basis(_ step: Step) -> CGFloat {
    let head = step.head.sizeThatFits(.unspecified).width + (step.connector == nil ? 0 : spacing / 2 + spacing * 2)
    let badge = step.badge.map { StageMarker.side + spacing + $0.sizeThatFits(.unspecified).width } ?? 0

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

private struct StageHead: View {
  let step: StageStep
  let number: Int
  let ticket: Ticket

  var body: some View {
    HStack(spacing: Space.xs) {
      StageMarker(step: step, number: number, ticket: ticket)
      StageName(step: step).font(.system(size: 14))
    }
    .fixedSize()
  }
}

private struct StageName: View {
  let step: StageStep

  var body: some View {
    Text(step.stage.name)
      .fontWeight(step.isCurrent ? .semibold : .regular)
      .foregroundStyle(color)
      .lineLimit(1)
      .accessibilityHidden(true)
  }

  private var color: Color {
    switch step.state {
    case .current, .completed: Palette.text
    case .skipped: Palette.muted
    case .pending: Palette.dim
    }
  }
}

private struct StageBadge: View {
  let step: StageStep
  let ticket: Ticket
  @State private var showsReason = false

  var body: some View {
    switch step.state {
    case .skipped(let reason):
      Button("Skipped") { showsReason = true }
        .buttonStyle(.plain)
        .modifier(StageBadgeLook(color: Palette.muted))
        .pointerStyle(.link)
        .accessibilityLabel("Why \(step.stage.name) was skipped")
        .popover(isPresented: $showsReason, arrowEdge: .bottom) {
          Text(reason ?? "Not required for this ticket.")
            .font(.system(size: 13))
            .foregroundStyle(Palette.text)
            .frame(maxWidth: 300, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
            .padding(Space.sm)
        }
    case .current:
      if let label = ticket.stageStateLabel { Text(label).modifier(StageBadgeLook(color: ticket.stageTint)) }
    default:
      EmptyView()
    }
  }
}

private struct StageBadgeLook: ViewModifier {
  let color: Color

  func body(content: Content) -> some View {
    content
      .font(.system(size: 12))
      .foregroundStyle(color)
      .lineLimit(1)
      .padding(.horizontal, Space.xs)
      .padding(.vertical, 1)
      .background(color.opacity(0.12), in: .capsule)
  }
}

private struct StageMarker: View {
  static let side: CGFloat = 22
  let step: StageStep
  let number: Int
  let ticket: Ticket

  var body: some View {
    ZStack {
      switch step.state {
      case .completed:
        Circle().fill(Palette.accent.opacity(0.06))
        Circle().strokeBorder(Palette.accent.opacity(0.4))
        Image(systemName: "checkmark").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.accent)
      case .skipped:
        Circle().strokeBorder(Palette.dim, style: StrokeStyle(lineWidth: 1, dash: [2.5, 2.5]))
        Image(systemName: "minus").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.muted)
      case .pending:
        Circle().strokeBorder(Palette.text.opacity(0.14))
        Text("\(number)").font(.mono(11)).foregroundStyle(Palette.dim)
      case .current(.running):
        Circle().strokeBorder(ticket.stageTint)
        Circle().fill(ticket.stageTint).frame(width: 6, height: 6)
      case .current(let status):
        Circle().strokeBorder(ticket.stageTint)
        Image(systemName: Self.symbol(status)).font(.system(size: 9, weight: .bold)).foregroundStyle(ticket.stageTint)
      }
    }
    .frame(width: Self.side, height: Self.side)
    .overlay {
      if step.isCurrent { Circle().strokeBorder(ticket.stageTint).padding(-3) }
    }
    .accessibilityElement()
    .accessibilityLabel(step.stage.name)
    .accessibilityValue(spoken)
  }

  private static func symbol(_ status: TicketStatus) -> String {
    switch status {
    case .approval: "pause.fill"
    case .blocked: "exclamationmark.triangle.fill"
    case .stopped: "stop.fill"
    case .waiting: "questionmark"
    default: "pause.fill"
    }
  }

  private var spoken: String {
    switch step.state {
    case .completed: "Completed"
    case .skipped: "Skipped"
    case .pending: "Not started"
    case .current: ticket.stageStateLabel ?? "In progress"
    }
  }
}

extension StageStep {
  fileprivate var isCurrent: Bool {
    if case .current = state { return true }

    return false
  }

  fileprivate var finished: Bool {
    if case .completed = state { return true }

    return false
  }
}

extension Ticket {
  var stageTint: Color {
    switch status {
    case .running: Palette.accent
    case .blocked, .stopped: Palette.red
    default: Palette.yellow
    }
  }
}
