import SwiftUI
import VisorKit

struct ConversationGlance: View {
  private static let shownRuns = 5
  @Environment(AppModel.self) private var app
  let item: Ticket

  var body: some View {
    let read = app.queries[ChatsService.snapshot(item.key)]
    let question = read.value.flatMap { Message.openQuestion($0.messages) }
    let options = read.value?.permission?.options.map(\.label) ?? question?.options.map(\.label) ?? []

    VStack(alignment: .leading, spacing: 10) {
      heading(model: read.value?.agent.model)

      if item.kind.hasStages, !item.stages.isEmpty { StageSummary(ticket: item).font(.footnote) }

      PeekText(
        text: read.value?.permission?.title ?? question?.question ?? item.question ?? said(read.value)
          ?? item.statusLine)

      if !options.isEmpty {
        WrappingRow(spacing: 6) {
          ForEach(Array(options.enumerated()), id: \.offset) { _, option in
            Text(option).lineLimit(1).padding(.horizontal, 10).padding(.vertical, 5)
              .background(Palette.text.opacity(0.08), in: .capsule)
          }
        }
        .font(.footnote.weight(.medium))
        .foregroundStyle(Palette.text)
      }

      runs
    }
    .task { await read.refresh() }
  }

  private func heading(model: ModelOption?) -> some View {
    HStack(alignment: .top, spacing: 8) {
      StatusIcon(ticket: item)

      VStack(alignment: .leading, spacing: 4) {
        Text(item.summary).font(.headline).foregroundStyle(Palette.text).lineLimit(3)

        HStack(spacing: 6) {
          Text(
            [app.project(at: item.repository)?.name, item.shownKey ?? ConversationRow.when(item.updated)]
              .compactMap(\.self).joined(separator: " · ")
          )
          .lineLimit(1)

          Spacer(minLength: 8)

          if let provider = model?.provider ?? item.provider {
            ProviderMark(provider: provider, size: 14)
            if let model { Text(model.shortName).lineLimit(1).fixedSize() }
          }
        }
        .font(.footnote)
        .foregroundStyle(Palette.muted)
      }
    }
  }

  @ViewBuilder private var runs: some View {
    let here = app.dashboard?.runs(of: item.key) ?? []
    let rows =
      here.map { ($0.runMark, $0.summary, $0.provider) } + (item.runs ?? []).map { ($0.mark, $0.title, $0.provider) }

    if !rows.isEmpty {
      VStack(alignment: .leading, spacing: 8) {
        ForEach(Array(rows.prefix(Self.shownRuns).enumerated()), id: \.offset) { _, row in
          RunRowLabel(mark: row.0, title: row.1, provider: row.2)
        }

        if rows.count > Self.shownRuns {
          Text("\(rows.count - Self.shownRuns) more").foregroundStyle(Palette.dim)
        }
      }
      .font(.subheadline)
    }
  }

  private func said(_ chat: ConversationSnapshot?) -> String? {
    chat?.messages.last { $0.role == .assistant && !$0.text.isEmpty }?.text
  }
}
