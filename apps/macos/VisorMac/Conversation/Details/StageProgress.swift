import SwiftUI
import VisorKit

struct StageProgress: View {
  let ticket: Ticket
  @State private var showsResults = false

  var body: some View {
    let steps = ticket.stageSteps

    DetailsSection("Progress") {
      Text("\(steps.filter(\.passed).count) of \(steps.count)").foregroundStyle(Palette.dim)
    } content: {
      VStack(alignment: .leading, spacing: 0) {
        StageList(ticket: ticket)

        if let next {
          Text(next).font(.desk(.caption)).foregroundStyle(Palette.dim).lineSpacing(2).padding(.top, Space.sm)
        }

        if !ticket.results.isEmpty {
          FoldRow(
            ticket.results.count == 1 ? "1 stage result" : "\(ticket.results.count) stage results", open: $showsResults
          )
          .drawerRow()
          .padding(.top, Space.xs)

          if showsResults {
            ForEach(Array(ticket.results.enumerated()), id: \.offset) { index, result in
              StageResultRow(ticket: ticket, result: result, expanded: index == ticket.results.count - 1)
            }
          }
        }
      }
    }
  }

  private var next: String? {
    guard ticket.status == .running, let index = ticket.stageIndex, ticket.stages.indices.contains(index + 1)
    else { return nil }

    let coming = ticket.stages[index + 1].name

    return ticket.mode == .auto
      ? "\(coming) starts on its own when \(ticket.stageName) finishes."
      : "\(coming) waits for your approval when \(ticket.stageName) finishes."
  }
}

private struct StageResultRow: View {
  let ticket: Ticket
  let result: StageResult
  @State private var expanded: Bool
  @State private var full = false

  init(ticket: Ticket, result: StageResult, expanded: Bool) {
    self.ticket = ticket
    self.result = result
    _expanded = State(initialValue: expanded)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Button {
        DeskMotion.panel { expanded.toggle() }
      } label: {
        HStack(spacing: Space.sm) {
          Image(systemName: symbol).font(.system(size: 11, weight: .semibold)).foregroundStyle(tint).frame(width: 14)
          Text(title).foregroundStyle(Palette.text)
          Spacer(minLength: 0)
          Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
            .rotationEffect(.degrees(expanded ? 90 : 0))
        }
        .contentShape(.rect)
      }
      .accessibilityValue(expanded ? "Expanded" : "Collapsed")

      if expanded {
        VStack(alignment: .leading, spacing: Space.xs) {
          Text(InlineMarkdown.read(result.summary)).lineLimit(full ? nil : 3).lineSpacing(2)
            .foregroundStyle(Palette.muted).textSelection(.enabled)

          ForEach(result.blockers ?? [], id: \.self) { Text($0).foregroundStyle(Palette.red) }

          HStack(spacing: Space.sm) {
            if let at = ISO8601.date(result.recordedAt) {
              Text(at.formatted(date: .abbreviated, time: .shortened)).foregroundStyle(Palette.dim)
            }

            Button(full ? "Less" : "Full result") { full.toggle() }.foregroundStyle(Palette.accent)
          }
          .font(.desk(.caption))
        }
        .padding(.leading, 14 + Space.sm)
      }
    }
    .padding(.vertical, Space.xs)
    .drawerRow()
  }

  private var title: String {
    [ticket.stageName(result.stage), result.returnedTo.map(ticket.stageName)].compactMap(\.self)
      .joined(separator: " → ")
  }

  private var symbol: String {
    switch result.outcome {
    case "completed": "checkmark"
    case "skipped": "minus"
    case "blocked": "exclamationmark.triangle"
    case "returned": "arrow.uturn.backward"
    default: "circle"
    }
  }

  private var tint: Color {
    switch result.outcome {
    case "completed": Palette.green
    case "blocked": Palette.red
    case "returned": Palette.yellow
    default: Palette.dim
    }
  }
}
