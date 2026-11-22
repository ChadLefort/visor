import AppIntents
import SwiftUI
import VisorKit

/// Needs you in Siri: the first few rows in the server's words, each with its main action when it's
/// Approve, and Open.
struct NeedsSnippet: View {
  let rows: [NeedRow]
  let total: Int

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      if rows.isEmpty {
        Text("Nothing needs you.").font(.body).foregroundStyle(Palette.muted)
      }

      ForEach(rows) { row in
        HStack(spacing: 10) {
          NeedIcon(kind: row.need)

          VStack(alignment: .leading, spacing: 2) {
            Text(row.title).font(.subheadline.weight(.semibold)).lineLimit(1)
            Text([row.ref, row.detail].compactMap { $0 }.joined(separator: " · "))
              .font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
          }

          Spacer(minLength: 0)

          if let key = row.conversation, let approve = row.actions.first(where: { $0.id == "approve" }) {
            Button(approve.label, intent: ApproveIntent(key: key)).buttonStyle(.borderedProminent).tint(Palette.accent)
          }

          Button("Open", intent: OpenURLIntent(Self.link(row).url))
        }
        .buttonStyle(.bordered)
        .controlSize(.small)
      }

      if total > rows.count {
        Button("All \(total) in Needs you", intent: OpenURLIntent(DeepLink.needs.url))
          .buttonStyle(.plain).font(.footnote).foregroundStyle(Palette.accent)
      }
    }
    .padding()
  }

  /// Where a row opens, as Home's Needs you opens it.
  static func link(_ row: NeedRow) -> DeepLink {
    if let key = row.conversation { return .chat(key) }

    return switch row.need {
    case .event: .calendar
    case .todo: .todos
    default: .needs
    }
  }
}

/// A conversation in Siri: its title and key, where it is among its stages, and what it's doing.
struct ConversationSnippet: View {
  let ticket: Ticket

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(ticket.summary).font(.headline).lineLimit(2)

      Text(([ticket.shownKey].compactMap { $0 } + [ticket.statusLine]).joined(separator: " · "))
        .font(.subheadline).foregroundStyle(Palette.muted)

      if !ticket.isChat, let current = ticket.stageIndex {
        HStack(spacing: 4) {
          ForEach(ticket.stages.indices, id: \.self) { index in
            Capsule().fill(index <= current ? Palette.accent : Palette.muted.opacity(0.3)).frame(height: 4)
          }
        }
        .accessibilityElement()
        .accessibilityLabel("Stage \(current + 1) of \(ticket.stages.count), \(ticket.stageName)")
      }

      if let detail = ticket.blocker ?? ticket.question {
        Text(detail).font(.footnote).lineLimit(3)
      }
    }
    .padding()
  }
}
