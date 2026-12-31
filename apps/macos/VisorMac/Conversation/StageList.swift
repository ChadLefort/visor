import SwiftUI
import VisorKit

struct StageList: View {
  let ticket: Ticket

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      ForEach(Array(ticket.stageSteps.enumerated()), id: \.element.id) { index, step in
        HStack(spacing: 10) {
          StageMarker(step: step, number: index + 1, ticket: ticket)
          StageName(step: step).font(.desk(.row))
          Spacer(minLength: 0)
          StageBadge(step: step, ticket: ticket)
        }
        .frame(minHeight: 26)
      }
    }
    .padding(.leading, 3)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Stages")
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
            .font(.desk(.body))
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
      .font(.desk(.caption))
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

  var passed: Bool {
    switch state {
    case .completed, .skipped: true
    default: false
    }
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
