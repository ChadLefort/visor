import SwiftUI
import VisorKit

struct StageList: View {
  let ticket: Ticket

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      ForEach(Array(ticket.stageSteps.enumerated()), id: \.element.id) { index, step in
        StageRow(ticket: ticket, step: step, number: index + 1)
      }
    }
    .padding(.leading, 3)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Stages")
  }
}

private struct StageRow: View {
  private static let gap: CGFloat = 10

  let ticket: Ticket
  let step: StageStep
  let number: Int
  @State private var chosen: Bool?

  var body: some View {
    let results = ticket.results.filter { $0.stage == step.id }
    let open = !results.isEmpty && (chosen ?? (step.isCurrent && ticket.status == .blocked))

    VStack(alignment: .leading, spacing: Space.xs) {
      if results.isEmpty {
        line(open: nil)
      } else {
        Button {
          DeskMotion.panel { chosen = !open }
        } label: {
          line(open: open).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityValue(open ? "Shown" : "Folded")
        .help(open ? "Hide the result" : "Show the result")
      }

      if open {
        ForEach(Array(results.enumerated()), id: \.offset) { StageResultText(ticket: ticket, result: $1) }
          .padding(.leading, StepMarker.side + Self.gap)
          .padding(.bottom, Space.xs)
      }
    }
  }

  private func line(open: Bool?) -> some View {
    HStack(spacing: Self.gap) {
      StageMarker(step: step, number: number, ticket: ticket)
      StageName(step: step).font(.desk(.body))
      Spacer(minLength: 0)
      StageBadge(step: step, ticket: ticket)
      FoldChevron(open: open == true).foregroundStyle(Palette.dim).opacity(open == nil ? 0 : 1)
    }
    .frame(minHeight: 26)
  }
}

private struct StageResultText: View {
  let ticket: Ticket
  let result: StageResult

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      if let returned = result.returnedTo {
        Text("Sent back to \(ticket.stageName(returned))").foregroundStyle(Palette.yellow)
      }

      Text(InlineMarkdown.read(result.summary.isEmpty ? "Not required for this ticket." : result.summary))
        .font(.desk(.body)).lineSpacing(2)
        .foregroundStyle(Palette.muted).textSelection(.enabled)

      ForEach(result.blockers ?? [], id: \.self) { Text($0).font(.desk(.body)).foregroundStyle(Palette.red) }

      if let at = ISO8601.date(result.recordedAt) {
        Text(at.formatted(date: .abbreviated, time: .shortened)).foregroundStyle(Palette.dim)
      }
    }
    .font(.desk(.note))
    .frame(maxWidth: .infinity, alignment: .leading)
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

  var body: some View {
    switch step.state {
    case .skipped: Text("Skipped").modifier(StageBadgeLook(color: Palette.muted))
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
      .font(.desk(.note))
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
  var isCurrent: Bool {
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
