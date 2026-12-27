import SwiftUI
import VisorKit

struct CronsView: View {
  enum Showing: String, CaseIterable {
    case all = "All crons"
    case attention = "Needs attention"
    case on = "On"
    case off = "Off"
  }

  @Environment(AppModel.self) private var app
  @ShownDashboard private var dashboard
  @State private var switches = CronSwitches()
  @State private var query = ""
  @State private var showing = Showing.all
  @State private var creating = false
  @State private var template: CronTemplate?
  @State private var editing: Cron?
  @State private var deleting: Cron?

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.md) {
        header

        if dashboard == nil { CronCardsGhost() }

        ForEach(shown) { cron in
          CronCard(cron: cron, enabled: switches.binding(cron, app: app)) {
            editing = cron
          } delete: {
            deleting = cron
          }
          .contextMenu {
            Button("Edit", systemImage: "pencil") { editing = cron }
            Divider()
            Button("Delete", systemImage: "trash", role: .destructive) { deleting = cron }
          }
          .cronDeletion(cron, isPresented: $deleting.presents(cron))
        }

        if dashboard != nil, crons.isEmpty { SuggestedCrons { template = $0 } }

        if !crons.isEmpty, shown.isEmpty {
          Text("No crons match.").font(.system(size: 14)).foregroundStyle(Palette.muted).padding(.vertical, Space.lg)
        }
      }
      .pageColumn(top: Space.lg, bottom: Space.pageBottom)
    }
    .scrollEdgeFades()
    .ringRefreshable { await app.refresh() }
    .sheet(isPresented: $creating) { MacCronEditor(cron: nil).failureAlert() }
    .sheet(item: $template) { MacCronEditor(cron: nil, template: $0).failureAlert() }
    .sheet(item: $editing) { MacCronEditor(cron: $0).failureAlert() }
    .onChange(of: dashboard?.crons) { switches.settle(crons) }
  }

  private var crons: [Cron] { dashboard?.crons ?? [] }

  private var shown: [Cron] {
    crons.filter { cron in
      let on = switches.binding(cron, app: app).wrappedValue
      let fits =
        switch showing {
        case .all: true
        case .attention: on && cron.runs?.first?.failed == true
        case .on: on
        case .off: !on
        }

      return fits
        && (query.isEmpty || [cron.title, cron.prompt ?? ""].contains { $0.localizedStandardContains(query) })
    }
  }

  @ViewBuilder private var header: some View {
    CronsHeading { creating = true }

    if !crons.isEmpty {
      HStack(spacing: Space.sm) {
        ViewThatFits(in: .horizontal) {
          DeskSearchField(prompt: "Filter crons", text: $query, width: 400)
          DeskSearchField(prompt: "Filter crons", text: $query, width: 180)
        }
        .padding(.horizontal, -ToolbarButtonStyle.itemGap)

        Menu {
          Picker("Show crons", selection: $showing) {
            ForEach(Showing.allCases, id: \.self) { Text($0.rawValue).tag($0) }
          }
          .pickerStyle(.inline)
        } label: {
          HStack(spacing: Space.xxs) {
            Text(showing == .all ? "Show crons" : showing.rawValue)
            Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold))
          }
        }
        .menuStyle(.button)
        .buttonStyle(ToolbarButtonStyle())
        .fixedSize()
      }
      .padding(.bottom, Space.xxs)
    }
  }
}

private struct CronsHeading: View {
  let create: () -> Void

  var body: some View {
    HStack(alignment: .center) {
      Text("Crons").font(.system(size: 20, weight: .semibold)).foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)
      Spacer(minLength: Space.md)
      Button("New cron", systemImage: "plus", action: create).buttonStyle(BoardButtonStyle(prominent: true))
    }
  }
}

struct CronsGhost: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.md) {
        CronsHeading {}

        if app.dashboard?.crons?.isEmpty == false {
          Color.clear.frame(height: ControlHeight.regular).padding(.bottom, Space.xxs)
        }

        CronCardsGhost()
      }
      .pageColumn(top: Space.lg, bottom: Space.pageBottom)
    }
    .scrollEdgeFades()
  }
}

private struct CronCardsGhost: View {
  private static let most = 6

  @Environment(AppModel.self) private var app

  var body: some View {
    let crons = app.dashboard?.crons ?? []

    if crons.isEmpty {
      if app.dashboard != nil { SuggestedCronsNote() }

      ForEach(Array(CronTemplate.all.prefix(app.dashboard == nil ? 2 : Self.most).enumerated()), id: \.offset) {
        index, template in
        CronCardShell(name: template.name, prompt: template.prompt, enabled: .constant(false), wave: index) {
          Text(template.summary)
        } footer: {
          Text("Switch it on to run it on this schedule.").font(.system(size: 13)).frame(minHeight: 32)
        }
      }
    } else {
      ForEach(Array(crons.prefix(Self.most).enumerated()), id: \.offset) { index, cron in
        CronCardShell(name: cron.title, prompt: cron.prompt, enabled: .constant(cron.isEnabled), wave: index) {
          Text("\(cron.scheduleText()) · \(CronRow.next(cron, enabled: cron.isEnabled))")
          ForEach(cron.notes, id: \.self) { CronNoteLabel(note: $0) }
        } footer: {
          VStack(alignment: .leading, spacing: Space.xs) {
            Text(cron.runs?.first.map { "\($0.label)  \(BotTime.text($0.at))" } ?? "No runs yet.").frame(minHeight: 32)

            if let runs = cron.runs, runs.count > 1 { Text("Earlier runs (\(runs.count - 1))") }
          }
          .font(.system(size: 13))
          .frame(maxWidth: .infinity, alignment: .leading)

          HStack(spacing: Space.xs) { ForEach(["Run now", "Edit", "Delete"], id: \.self) { Button($0) {} } }
            .buttonStyle(BoardButtonStyle())
            .fixedSize()
        }
      }
    }
  }
}

private struct CronCard: View {
  @Environment(AppModel.self) private var app
  let cron: Cron
  @Binding var enabled: Bool
  let edit: () -> Void
  let delete: () -> Void
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var earlier = false

  var body: some View {
    CronCardShell(name: cron.title, prompt: cron.prompt, enabled: $enabled) {
      Text("\(cron.scheduleText()) · \(CronRow.next(cron, enabled: enabled))").monospacedDigit()
      ForEach(cron.notes, id: \.self) { CronNoteLabel(note: $0) }
    } footer: {
      runs.frame(maxWidth: .infinity, alignment: .leading)
      actions
    }
  }

  @ViewBuilder private var runs: some View {
    let all = cron.runs ?? []

    if let last = all.first {
      VStack(alignment: .leading, spacing: Space.xs) {
        WrappingRow(spacing: Space.sm, lineSpacing: Space.xxs) { run(last) }.frame(minHeight: 32)

        if all.count > 1 {
          DisclosureGroup("Earlier runs (\(all.count - 1))", isExpanded: $earlier) {
            Grid(alignment: .leading, horizontalSpacing: Space.sm, verticalSpacing: Space.xs) {
              ForEach(Array(all.dropFirst().enumerated()), id: \.offset) { _, item in GridRow { run(item) } }
            }
          }
          .foldsFromLabel()
          .foregroundStyle(Palette.muted)
        }
      }
      .font(.system(size: 13))
      .lineLimit(1)
    } else {
      Text("No runs yet.").font(.system(size: 13)).foregroundStyle(Palette.dim).frame(minHeight: 32)
    }
  }

  @ViewBuilder private func run(_ run: CronRun) -> some View {
    Text(run.label).foregroundStyle(run.failed ? Palette.red : Palette.green)
    Text(BotTime.text(run.at)).foregroundStyle(Palette.muted).monospacedDigit()

    HStack(spacing: Space.sm) {
      if run.manual == true { Text("by you").foregroundStyle(Palette.muted) }

      if let error = run.error {
        Text(error).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.tail).help(error)
      }

      if let chat = run.chat {
        Button("Open chat") { app.showConversation(chat) }.buttonStyle(.plain).foregroundStyle(Palette.accent)
          .pointerStyle(.link)
      }
    }
  }

  private var actions: some View {
    HStack(spacing: Space.xs) {
      CronRunButton(cron: cron)
      Button("Edit", systemImage: "pencil", action: edit)
      Button("Delete", systemImage: "trash", action: delete)
    }
    .buttonStyle(BoardButtonStyle())
    .fixedSize()
  }
}
