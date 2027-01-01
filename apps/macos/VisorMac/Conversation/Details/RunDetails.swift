import SwiftUI
import VisorKit

struct RunDetails: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  let ticket: Ticket
  let git: GitModel
  let review: (() -> Void)?
  let external: TicketLinks?
  let addRun: () -> Void

  var body: some View {
    VStack(spacing: 0) {
      sections

      if let usage = model.usage { UsageStrip(usage: usage, context: model.agent?.context, misses: misses?.value) }

      if let review {
        Button("Review changes", systemImage: "chevron.left.forwardslash.chevron.right", action: review)
          .buttonStyle(BoardButtonStyle())
          .help("The whole diff, where you can comment on lines and send the review to Visor")
          .padding(.vertical, Space.md)
          .frame(maxWidth: .infinity)
      }
    }
    .task(id: ticket.key) { await misses?.watch() }
  }

  private var misses: Cached<CacheMisses>? {
    model.client.map { app.queries(for: $0)[ChatsService.cacheMisses(ticket.key)] }
  }

  private var sections: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        if !ticket.isChat { about }

        LinkedReader(external: external) { items in
          if let items { DetailsLinks(items: items, ruled: !ticket.isChat) }
        }

        if ticket.kind.hasStages { StageProgress(ticket: ticket) }

        RunProgress(addRun: addRun)
        ArtifactsSection()
        WhereSection(ticket: ticket, git: git)
      }
      .buttonStyle(.plain)
      .padding(.top, Space.xxs)
      .padding(.horizontal, Space.md)
    }
    .contentMargins(.bottom, Space.md, for: .scrollContent)
    .scrollEdgeFades()
    .scrollIndicators(.never)
    // oxlint-disable-next-line visor/comments -- a scroll view clips at its edges, so it reaches the panel's own and a row's highlight isn't cut off at the text
    .padding(.horizontal, -Space.md)
  }

  private var about: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      if !ticket.description.isEmpty { MarkdownText(text: ticket.description).textSelection(.enabled) }

      StartedLine(ticket: ticket)
    }
    .padding(.top, Space.sm)
    .padding(.bottom, Space.xs)
  }
}

struct StartedLine: View {
  let ticket: Ticket

  var body: some View {
    if let started = ISO8601.date(ticket.createdAt) {
      let time = started.formatted(date: .omitted, time: .shortened)

      Text(
        Calendar.current.isDateInToday(started)
          ? "Started at \(time)" : "Started \(started.formatted(.dateTime.month(.abbreviated).day())) at \(time)"
      )
      .font(.desk(.note))
      .foregroundStyle(Palette.dim)
    }
  }
}

private struct DetailsLinks: View {
  @Environment(ConversationModel.self) private var model
  let items: LinkedItems
  let ruled: Bool
  @State private var sheet: LinkedSheet?

  var body: some View {
    DetailsSection("Linked", ruled: ruled) {
      HeaderButton(title: "Link a ticket or page", symbol: "plus") { sheet = .picker }
    } content: {
      VStack(alignment: .leading, spacing: 0) {
        LinkedRows(kind: .tickets, items: items, sheet: $sheet)
        LinkedRows(kind: .pulls, items: items, sheet: $sheet)
        LinkedRows(kind: .planning, items: items, sheet: $sheet)
        LinkedRows(kind: .links, items: items, sheet: $sheet)

        if items.linkCount == 0 {
          Text("Nothing linked yet").foregroundStyle(Palette.dim).padding(.horizontal, Space.md)
        }
      }
      .drawerRows()
    }
    .linkedSheets(items, sheet: $sheet, edge: .leading)
  }
}

private struct ArtifactsSection: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.openURL) private var openURL
  @State private var artifact: ArtifactSummary?

  var body: some View {
    let artifacts = model.artifacts
    let claude = model.claudeArtifacts

    if !artifacts.isEmpty || !claude.isEmpty {
      DetailsSection("Artifacts") {
        VStack(alignment: .leading, spacing: 0) {
          ForEach(artifacts) { item in
            PopoverRow(
              item.title, detail: [item.kindLabel, item.updated?.ago].compactMap(\.self).joined(separator: " · ")
            ) {
              artifact = item
            } lead: {
              RowSymbol(item.kind.symbol)
            }
            .itemActions {
              Button("Open", systemImage: "arrow.up.forward.app") { artifact = item }
              Button("Copy title", systemImage: "doc.on.doc") { Clipboard.copy(item.title) }
            }
          }

          ForEach(claude) { item in
            PopoverRow(item.title, detail: "claude.ai") {
              if let url = item.destination { openURL(url) }
            } lead: {
              RowSymbol("chevron.left.forwardslash.chevron.right")
            }
            .disabled(item.destination == nil)
            .itemActions {
              if let url = item.destination {
                Button("Open in browser", systemImage: "safari") { openURL(url) }
                Button("Copy link", systemImage: "link") { Clipboard.copy(url) }
              }
            }
          }
        }
        .drawerRows()
      }
      .detailSheet(item: $artifact) { ArtifactViewer(id: $0.id).environment(model) }
    }
  }
}

extension View {
  // oxlint-disable-next-line visor/comments -- a popover's row pads itself, so in the panel its text would sit further in than the headings
  fileprivate func drawerRows() -> some View { padding(.horizontal, -Space.md) }
}
