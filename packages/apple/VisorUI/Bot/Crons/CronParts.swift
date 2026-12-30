import SwiftUI
import VisorKit

@Observable
final class CronSwitches {
  private var switched: [String: Bool] = [:]

  func binding(_ cron: Cron, app: AppModel) -> Binding<Bool> {
    Binding(get: { self.switched[cron.id] ?? cron.enabled }, set: { self.set(cron, $0, app: app) })
  }

  func settle(_ crons: [Cron]) {
    switched = switched.filter { id, on in crons.first { $0.id == id }?.enabled != on }
  }

  private func set(_ cron: Cron, _ on: Bool, app: AppModel) {
    switched[cron.id] = on

    Task {
      let worked: Void? = await app.attempt("Couldn't turn \(cron.name) \(on ? "on" : "off")") {
        try await $0.setCron(cron.id, enabled: on)
      }

      if worked == nil { switched[cron.id] = nil }
    }
  }
}

@Observable
final class CronStarts {
  private var starting: Set<String> = []
  private var started: [String: CronRun] = [:]

  func isStarting(_ cron: Cron) -> Bool { starting.contains(cron.id) }

  func latest(_ cron: Cron) -> CronRun? { started[cron.id] }

  func status(_ cron: Cron) -> String? {
    if isStarting(cron) { return "Starting…" }

    return latest(cron).map { [$0.label, $0.error ?? BotTime.text($0.at)].joined(separator: " · ") }
  }

  func forgetFinished() { started = [:] }

  func run(_ cron: Cron, app: AppModel) {
    guard starting.insert(cron.id).inserted else { return }

    started[cron.id] = nil

    Task {
      defer { starting.remove(cron.id) }

      let run = await app.attempt("Couldn't run \(cron.name)") { try await $0.runCron(cron) }

      started[cron.id] = run ?? nil
    }
  }
}

struct CronRunButton: View {
  @Environment(AppModel.self) private var app
  let cron: Cron

  var body: some View {
    let starting = app.cronStarts.isStarting(cron)

    Button {
      app.cronStarts.run(cron, app: app)
    } label: {
      Label {
        Text(starting ? "Starting…" : "Run now")
      } icon: {
        if starting { LoadingRing(size: .small) } else { Image(systemName: "play.fill") }
      }
    }
    .accessibilityLabel(starting ? "Starting \(cron.name)" : "Run \(cron.name) now")
    .disabled(starting)
    .swipe(.run)
  }
}

extension View {
  func cronStartFeedback(_ cron: Cron, in starts: CronStarts) -> some View {
    sensoryFeedback(trigger: starts.latest(cron)) { _, run in run.map { $0.failed ? .error : .success } }
  }
}

struct CronRow: View {
  @Environment(AppModel.self) private var app
  let cron: Cron
  @Binding var enabled: Bool
  let open: () -> Void

  var body: some View {
    HStack(spacing: 12) {
      Button(action: open) {
        VStack(alignment: .leading, spacing: 3) {
          Text(cron.name).foregroundStyle(Palette.text)
          Text(cron.summary).font(.footnote).foregroundStyle(Palette.muted)
          Text(app.cronStarts.status(cron) ?? CronRow.next(cron, enabled: enabled))
            .font(.footnote)
            .foregroundStyle(tone)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)

      Toggle("Run \(cron.name) on schedule", isOn: $enabled).labelsHidden()
    }
    .cronStartFeedback(cron, in: app.cronStarts)
  }

  private var tone: Color {
    guard let run = app.cronStarts.latest(cron) else { return Palette.dim }

    return run.failed ? Palette.red : Palette.green
  }

  static func next(_ cron: Cron, enabled: Bool) -> String {
    cron.next(enabled: enabled) { "Next \(BotTime.text($0))" }
  }
}
