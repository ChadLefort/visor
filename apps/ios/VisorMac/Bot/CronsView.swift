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
  @State private var switches = CronSwitches()
  @State private var query = ""
  @State private var showing = Showing.all
  @State private var opened: String?
  @State private var creating = false
  @State private var editing: Cron?
  @State private var deleting: Cron?

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.md) {
        header

        ForEach(shown) { cron in
          CronCard(cron: cron, enabled: switches.binding(cron, app: app)) {
            editing = cron
          } delete: {
            deleting = cron
          }
          .contextMenu {
            Button("Open", systemImage: "arrow.up.forward") { opened = cron.id }
            Button("Edit", systemImage: "pencil") { editing = cron }
            Divider()
            Button("Delete", systemImage: "trash", role: .destructive) { deleting = cron }
          }
          .cronDeletion(cron, isPresented: $deleting.presents(cron))
        }

        if !crons.isEmpty, shown.isEmpty {
          Text("No crons match.").font(.system(size: 14)).foregroundStyle(Palette.muted).padding(.vertical, Space.lg)
        }
      }
      .pageColumn(top: Space.lg, bottom: Space.pageBottom)
    }
    .scrollEdgeFades()
    .ringRefreshable { await app.refresh() }
    .overlay {
      if app.dashboard != nil, crons.isEmpty {
        MascotEmptyState(
          title: "No crons", message: "Chats you schedule run here on their own.",
          primary: .init(label: "New cron", symbol: "plus") { creating = true })
      }
    }
    .navigationDestination(item: $opened) { CronDetail(id: $0, switches: switches) }
    .sheet(isPresented: $creating) { MacCronEditor(cron: nil).failureAlert() }
    .sheet(item: $editing) { MacCronEditor(cron: $0).failureAlert() }
    .onChange(of: app.dashboard?.crons) { switches.settle(crons) }
  }

  private var crons: [Cron] { app.dashboard?.crons ?? [] }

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
    if !crons.isEmpty {
      HStack(alignment: .center) {
        Text("Crons").font(.system(size: 20, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
        Spacer(minLength: Space.md)
        Button("New cron", systemImage: "plus") { creating = true }.buttonStyle(BoardButtonStyle(prominent: true))
      }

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

private struct CronCard: View {
  @Environment(AppModel.self) private var app
  let cron: Cron
  @Binding var enabled: Bool
  let edit: () -> Void
  let delete: () -> Void
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var earlier = false

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      HStack(alignment: .top, spacing: Space.md) {
        VStack(alignment: .leading, spacing: Space.xxs) {
          Text(cron.title).font(.system(size: 17, weight: .semibold))
            .foregroundStyle(enabled ? Palette.text : Palette.muted)
          Text([cron.summary, CronRow.next(cron, enabled: enabled)].compactMap { $0 }.joined(separator: " · "))
            .font(.system(size: 13)).foregroundStyle(Palette.dim).monospacedDigit()
        }
        .lineLimit(1)

        Spacer(minLength: Space.md)

        Toggle("Run \(cron.title) on schedule", isOn: $enabled).labelsHidden().toggleStyle(BoardSwitch())
      }

      if let prompt = cron.prompt, !prompt.isEmpty {
        Text(Self.plain(prompt)).font(.system(size: 14.5))
          .foregroundStyle(Palette.text.opacity(enabled ? 0.9 : 0.6)).lineLimit(2)
          .frame(maxWidth: .infinity, alignment: .leading)
      }

      Rectangle().fill(Palette.borderSubtle).frame(height: 1)

      HStack(alignment: .top, spacing: Space.md) {
        runs
        Spacer(minLength: Space.md)
        actions
      }
    }
    .padding(Space.xl)
    .frame(maxWidth: .infinity, alignment: .leading)
    .boardCard()
  }

  private static func plain(_ prompt: String) -> String {
    let inline =
      (try? AttributedString(markdown: prompt, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
      .map { String($0.characters) } ?? prompt

    return inline.split(whereSeparator: \.isNewline)
      .map { $0.trimmingPrefix(/\s*(#+|[-*>]|\d+\.)\s+/) }
      .filter { !$0.isEmpty }
      .joined(separator: " ")
  }

  @ViewBuilder private var runs: some View {
    let all = cron.runs ?? []

    if let last = all.first {
      VStack(alignment: .leading, spacing: Space.xs) {
        run(last)

        if all.count > 1 {
          DisclosureGroup("Earlier runs (\(all.count - 1))", isExpanded: $earlier) {
            VStack(alignment: .leading, spacing: Space.xs) {
              ForEach(Array(all.dropFirst().enumerated()), id: \.offset) { _, item in run(item) }
            }
            .padding(.top, Space.xs)
          }
          .font(.system(size: 13))
          .foregroundStyle(Palette.muted)
        }
      }
    } else {
      Text("No runs yet.").font(.system(size: 13)).foregroundStyle(Palette.dim).frame(minHeight: 30)
    }
  }

  private func run(_ run: CronRun) -> some View {
    HStack(spacing: Space.sm) {
      Text(run.label).foregroundStyle(run.failed ? Palette.red : Palette.green)
      Text(BotTime.text(run.at)).foregroundStyle(Palette.muted).monospacedDigit()

      if let chat = run.chat {
        Button("Open chat") { app.showConversation(chat) }.buttonStyle(.plain).foregroundStyle(Palette.text)
          .pointerStyle(.link)
      }
    }
    .font(.system(size: 13))
    .frame(minHeight: 30)
  }

  private var actions: some View {
    HStack(spacing: Space.xxs) {
      CronRunButton(cron: cron)
      Button("Edit", systemImage: "pencil", action: edit)
      Button("Delete", systemImage: "trash", action: delete)
    }
    .buttonStyle(ToolbarButtonStyle())
  }
}
