import SwiftUI
import VisorKit

struct StageBar: View {
  let ticket: Ticket

  var body: some View {
    ViewThatFits(in: .horizontal) {
      StageLine(ticket: ticket, stacked: false)
      StageLine(ticket: ticket, stacked: true)
    }
    .padding(.vertical, Space.xs)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Stage \(ticket.stageName)")
  }
}

private struct StageLine: View {
  let ticket: Ticket
  let stacked: Bool

  var body: some View {
    let steps = ticket.stageSteps

    if stacked {
      HStack(alignment: .top, spacing: 0) {
        ForEach(Array(steps.enumerated()), id: \.element.id) { index, step in
          if index > 0 { connector(after: steps[index - 1]).padding(.horizontal, Space.xxs) }

          VStack(spacing: 6) {
            StageMarker(step: step, number: index + 1, ticket: ticket)
            StageName(step: step).font(.system(size: 13))
            StageBadge(step: step, ticket: ticket)
          }
          .fixedSize()
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    } else {
      HStack(alignment: .top, spacing: Space.xs) {
        ForEach(Array(steps.enumerated()), id: \.element.id) { index, step in
          HStack(alignment: .top, spacing: Space.xs) {
            StageMarker(step: step, number: index + 1, ticket: ticket)

            VStack(alignment: .leading, spacing: Space.xxs) {
              StageName(step: step).font(.system(size: 14)).frame(height: StageMarker.side)
              StageBadge(step: step, ticket: ticket)
            }
            .fixedSize()

            if index < steps.count - 1 { connector(after: step).padding(.leading, Space.xxs) }
          }
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  private func connector(after step: StageStep) -> some View {
    Rectangle()
      .fill(step.finished ? Palette.accent.opacity(0.4) : Palette.text.opacity(0.14))
      .frame(minWidth: Space.xs, maxWidth: .infinity, maxHeight: 1)
      .frame(height: StageMarker.side)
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
