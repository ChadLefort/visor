import SwiftUI
import VisorKit

struct AssignedTicketRow: View {
  @Environment(AppModel.self) private var app
  let candidate: Dashboard.JiraState.Candidate
  @State private var pick: RunsIn.Pick?
  @State private var starting = false

  var body: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 14) {
        mark

        VStack(alignment: .leading, spacing: 3) {
          title.fixedSize()
          key
        }

        Spacer(minLength: Space.md)
        controls
      }

      HStack(spacing: 14) {
        mark

        VStack(alignment: .leading, spacing: 3) {
          title

          HStack(spacing: Space.sm) {
            key
            Spacer(minLength: Space.sm)
            controls
          }
        }
      }
      .padding(.vertical, Space.sm)
    }
    .help(candidate.summary)
    .frame(maxWidth: .infinity, minHeight: ConversationRowLabel.height, alignment: .leading)
    .contentShape(.rect)
    .accessibilityIdentifier("assigned-\(candidate.key)")
    .task(id: candidate.key) { await app.queries[VmsService.runsIn(ticket: candidate.key)].load() }
    .itemActions {
      Button("Open ticket", systemImage: "ticket") { app.path.append(.jiraIssue(candidate.key)) }
      Button("Copy \(candidate.key)", systemImage: "doc.on.doc") { Clipboard.copy(candidate.key) }
    }
  }

  private var mark: some View {
    Image(systemName: "ticket").font(.system(size: 16)).foregroundStyle(Palette.dim)
      .frame(width: ConversationRowLabel.iconWidth)
  }

  private var key: some View {
    Text(candidate.key).font(.desk(.caption)).foregroundStyle(Palette.muted).lineLimit(1).fixedSize()
  }

  private var title: some View {
    Text(candidate.summary).font(.desk(.row)).foregroundStyle(Palette.text).lineLimit(1)
  }

  private var controls: some View {
    HStack(spacing: Space.sm) {
      RuntimeChoice(key: candidate.key, pick: $pick)
        .menuStyle(.button)
        .buttonStyle(.plain)
        .font(.desk(.body))
        .foregroundStyle(Palette.text)
        .boardChip()
        .disabled(starting)

      Button {
        Task {
          starting = true

          defer { starting = false }

          await app.startWork(on: candidate.key, in: pick)
        }
      } label: {
        Label(starting ? "Starting…" : "Start", systemImage: "play")
      }
      .buttonStyle(BoardButtonStyle(prominent: true, small: true))
      .fixedSize()
      .disabled(starting)
      .accessibilityLabel("Start \(candidate.key): \(candidate.summary)")
      .accessibilityIdentifier("assigned-start-\(candidate.key)")
    }
  }
}
