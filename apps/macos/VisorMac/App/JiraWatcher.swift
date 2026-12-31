import SwiftUI
import VisorKit

extension EnvironmentValues {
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
        Text(jira.baseline ? "Jira watcher active" : "Jira watcher initializing")
          .font(.desk(.row))
          .foregroundStyle(Palette.muted)
      }
      .boardChip()

      if let lastPoll {
        Text(lastPoll)
          .font(.desk(.caption))
          .monospacedDigit()
          .foregroundStyle(Palette.dim)
          .fixedSize()
      }
    }
    .accessibilityElement(children: .combine)
  }
}
