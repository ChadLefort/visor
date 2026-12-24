import SwiftUI
import VisorKit

struct ReviewSections: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.openURL) private var openURL
  let ticket: Ticket
  @State private var checks = Resource<TicketChecks>()

  var body: some View {
    if let said = ticket.results.last(where: { $0.stage == ticket.stage })?.summary {
      DrawerCard("Reviewer") {
        Text(InlineMarkdown.read(said)).lineSpacing(2).foregroundStyle(Palette.text).textSelection(.enabled)
      }
    }

    if ticket.pullRequest != nil { checksSection }
  }

  @ViewBuilder private var checksSection: some View {
    let runs = checks.value?.runs ?? []
    let statuses = checks.value?.checks ?? []

    DrawerCard(runs.isEmpty ? "Checks" : "Checks, \(checks.value?.passed ?? 0) of \(runs.count) passed") {
      VStack(spacing: 0) {
        if let problem = checks.problem {
          Text(problem).foregroundStyle(Palette.dim).drawerRow()
        } else if checks.loading {
          ForEach(0..<2, id: \.self) { index in
            Text(GhostSamples.line(index)).lineLimit(1).ghostRow(index, label: "Loading the checks").drawerRow()
          }
        } else if runs.isEmpty, statuses.isEmpty {
          Text("No checks have run yet.").foregroundStyle(Palette.dim).drawerRow()
        }

        ForEach(runs) { run in
          Button {
            if let url = run.link.available { openURL(url) }
          } label: {
            HStack(spacing: Space.sm) {
              CheckMark(state: run.state, size: 13)
              Text(run.name).foregroundStyle(Palette.text).lineLimit(1)
              Spacer(minLength: Space.xs)
              Text(run.state.label).foregroundStyle(Palette.dim)
            }
            .contentShape(.rect)
          }
          .disabled(run.link.available == nil)
          .help(run.link.available == nil ? run.link.reason ?? "" : "Open this run on GitHub")
          .drawerRow()
        }

        ForEach(statuses) { status in
          HStack(spacing: Space.sm) {
            Text(status.context).foregroundStyle(Palette.text).lineLimit(1)
            Spacer(minLength: Space.xs)
            Text(status.state.capitalized).foregroundStyle(Palette.dim)
          }
          .drawerRow()
        }
      }
    }
    .task(id: ticket.updatedAt) {
      await checks.load(model.client) { [key = ticket.key] in try await $0.ticketChecks(key) }
    }
  }
}
