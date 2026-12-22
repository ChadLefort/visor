import SwiftUI
import VisorKit

struct StageBar: View {
  let ticket: Ticket

  var body: some View {
    ViewThatFits(in: .horizontal) {
      row(scrolls: false) { _ in true }
      row(scrolls: false) { !$0.finished }
      row(scrolls: true, names: \.isCurrent)
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Stage \(ticket.stageName)")
  }

  private func row(scrolls: Bool, names: @escaping (StageStep) -> Bool) -> some View {
    let steps = ticket.stageSteps

    return StepRow(
      steps: steps, current: steps.first(where: \.isCurrent)?.id, finished: \.finished, scrolls: scrolls
    ) { index, step in
      StageHead(step: step, number: index + 1, ticket: ticket, named: names(step))
    } badge: { step in
      if names(step) { StageBadge(step: step, ticket: ticket) }
    }
  }
}

private struct StageHead: View {
  let step: StageStep
  let number: Int
  let ticket: Ticket
  let named: Bool

  var body: some View {
    HStack(spacing: Space.xs) {
      StageMarker(step: step, number: number, ticket: ticket)
      if named { StageName(step: step).font(.system(size: 14)) }
    }
    .hint(step.stage.name, shown: !named)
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
        .anchoredPopover(isPresented: $showsReason, arrowEdge: .bottom) {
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
  let step: StageStep
  let number: Int
  let ticket: Ticket

  var body: some View {
    StepMarker(mark: mark)
      .accessibilityElement()
      .accessibilityLabel(step.stage.name)
      .accessibilityValue(spoken)
  }

  private var mark: StepMark {
    switch step.state {
    case .completed: .done
    case .skipped: .skipped
    case .pending: .waiting(number)
    case .current(.running): .current(ticket.stageTint, .dot)
    case .current(let status): .current(ticket.stageTint, .symbol(Self.symbol(status)))
    }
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
