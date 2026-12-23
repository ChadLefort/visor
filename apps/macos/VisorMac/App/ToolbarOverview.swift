import SwiftUI
import VisorKit

struct ToolbarOverview: View {
  static func room(on place: Place) -> CGFloat { place == .code ? 1200 : DesktopLayout.shared.asideBreakpoint }

  @Environment(AppModel.self) private var app
  @Environment(\.toolbarNarrow) private var narrow
  @State private var needsOpen = false

  var body: some View {
    let running = app.dashboard?.running ?? []
    let needs = app.live.needs.rows

    HStack(spacing: Space.xs) {
      runningChip(running)
      needsChip(needs)
    }
    .padding(.leading, Space.sm)
  }

  @ViewBuilder
  private func runningChip(_ running: [Ticket]) -> some View {
    let label = chipLabel(running.count, one: "active run", many: "active runs", symbol: "waveform.path.ecg")

    if running.isEmpty {
      label.accessibilityElement(children: .combine)
    } else {
      Menu {
        ForEach(running) { ticket in
          Button(ticket.summary) { app.showConversation(ticket.key) }
        }
      } label: {
        label
      }
      .menuStyle(.button)
      .buttonStyle(.plain)
      .menuIndicator(.hidden)
      .fixedSize()
    }
  }

  @ViewBuilder
  private func needsChip(_ needs: [NeedRow]) -> some View {
    let label = chipLabel(needs.count, one: "need you", many: "need you", symbol: "checkmark.shield", open: needsOpen)

    if needs.isEmpty {
      label.accessibilityElement(children: .combine)
    } else {
      Button {
        needsOpen.toggle()
      } label: {
        label
      }
      .buttonStyle(.plain)
      .fixedSize()
      .anchoredPopover(isPresented: $needsOpen, arrowEdge: .bottom) {
        NeedsPopover(rows: needs) { needsOpen = false }
      }
    }
  }

  private func chipLabel(_ count: Int, one: String, many: String, symbol: String, open: Bool = false) -> some View {
    HStack(spacing: 6) {
      Image(systemName: symbol).font(.system(size: 13)).foregroundStyle(Palette.accent)
      Text(count, format: .number).font(.mono(14)).foregroundStyle(Palette.text)

      if !narrow { Text(count == 1 ? one : many).font(.system(size: 14)).foregroundStyle(Palette.muted) }
    }
    .boardChip(open: open)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(count) \(count == 1 ? one : many)")
  }
}

extension EnvironmentValues {
  // oxlint-disable-next-line visor/comments -- the web's page-columns breakpoint, carried in the contract
  /// The page column is narrower than the web's single-column breakpoint, so toolbar chips drop their words.
  @Entry var toolbarRoomy = false
}

struct JiraWatcher: View {
  static func room(on place: Place, pushed: Bool) -> CGFloat {
    switch place {
    case .home, .bot, .jira, .github, .usage: pushed ? 1360 : 1060
    case .calendar: 1840
    default: 1360
    }
  }

  let jira: Dashboard.JiraState

  private var lastPoll: String? {
    jira.lastPoll.flatMap(ISO8601.date).map {
      let day = $0.formatted(.dateTime.month(.abbreviated).day())

      return "Last poll \(day), \($0.formatted(date: .omitted, time: .shortened))"
    }
  }

  var body: some View {
    HStack(spacing: Space.xs) {
      HStack(spacing: 6) {
        Image(systemName: "arrow.triangle.branch").font(.system(size: 13)).foregroundStyle(Palette.accent)
        Text(jira.baseline == true ? "Jira watcher active" : "Jira watcher initializing")
          .font(.system(size: 14))
          .foregroundStyle(Palette.muted)
      }
      .boardChip()

      if let lastPoll {
        Text(lastPoll)
          .font(.system(size: 12))
          .monospacedDigit()
          .foregroundStyle(Palette.dim)
          .fixedSize()
      }
    }
    .accessibilityElement(children: .combine)
  }
}
