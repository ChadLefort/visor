import SwiftUI
import VisorKit

struct CronsView: View {
  enum Showing: String, CaseIterable {
    case attention = "Needs attention"
    case on = "On"
    case off = "Off"
  }

  @Environment(AppModel.self) private var app
  @ShownDashboard private var dashboard
  @State private var switches = CronSwitches()
  @State private var query = ""
  @State private var showing: Set<Showing> = []
  @State private var creating = false
  @State private var template: CronTemplate?
  @State private var editing: Cron?
  @State private var detailed: Cron?
  @State private var deleting: Cron?

  var body: some View {
    PageScroll(refresh: { await app.refresh() }) {
      VStack(alignment: .leading, spacing: Space.md) {
        toolbar

        if dashboard == nil { CronLinesGhost() }

        if !shown.isEmpty { lines }

        if dashboard != nil, crons.isEmpty { SuggestedCrons { template = $0 } }

        if !crons.isEmpty, shown.isEmpty {
          Text("No crons match.").font(.desk(.body)).foregroundStyle(Palette.muted).padding(.vertical, Space.lg)
        }
      }
      .pageColumn(top: Space.lg, bottom: Space.pageBottom)
    }
    .sheet(isPresented: $creating) { MacCronEditor(cron: nil).failureAlert() }
    .sheet(item: $template) { MacCronEditor(cron: nil, template: $0).failureAlert() }
    .sheet(item: $editing) { MacCronEditor(cron: $0).failureAlert() }
    .sheet(item: $detailed) { cron in CronRunsSheet(cron: crons.first { $0.id == cron.id } ?? cron).failureAlert() }
    .onChange(of: dashboard?.crons) { switches.settle(crons) }
    .onDisappear { app.cronStarts.forgetFinished() }
  }

  private var lines: some View {
    CronLines {
      ForEach(shown) { cron in
        CronLine(cron: cron, enabled: switches.binding(cron, app: app)) {
          editing = cron
        } details: {
          detailed = cron
        } delete: {
          deleting = cron
        }
        .cronDeletion(cron, isPresented: $deleting.presents(cron))
      }
    }
  }

  private var crons: [Cron] { dashboard?.crons ?? [] }

  private var shown: [Cron] {
    crons.filter { cron in
      let on = switches.binding(cron, app: app).wrappedValue
      let fits =
        showing.isEmpty
        || showing.contains { choice in
          switch choice {
          case .attention: on && cron.runs.first?.failed == true
          case .on: on
          case .off: !on
          }
        }

      return fits
        && (query.isEmpty || [cron.name, cron.prompt].contains { $0.localizedStandardContains(query) })
    }
  }

  private var choices: FilterGroup {
    FilterGroup(
      title: nil,
      rows: Showing.allCases.map { choice in
        FilterRow(id: choice.rawValue, title: choice.rawValue, selected: showing.contains(choice)) {
          showing.formSymmetricDifference([choice])
        }
      })
  }

  private var toolbar: some View {
    HStack(spacing: Space.xs) {
      Spacer(minLength: 0)

      if !crons.isEmpty {
        PageSearch(prompt: "Search crons", text: $query) {
          FilterButton(active: !showing.isEmpty, groups: [choices]) { showing = [] }
        }
      }

      Button("New cron", systemImage: "plus") { creating = true }.buttonStyle(BoardButtonStyle(prominent: true))
    }
  }
}

private struct CronLinesGhost: View {
  var body: some View {
    CronLines {
      ForEach(Array(CronTemplate.all.prefix(6).enumerated()), id: \.offset) { index, template in
        CronLineShell(
          title: template.name, prompt: template.prompt, enabled: .constant(false), when: template.summary, next: "Off"
        ) {
          Text(template.name)
        } runs: {
          Text("No runs yet")
        } actions: {
          EmptyView()
        }
        .ghost(index, label: index == 0 ? "Loading crons" : nil)
      }
    }
  }
}
