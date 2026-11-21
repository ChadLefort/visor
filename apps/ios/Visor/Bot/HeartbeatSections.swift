import SwiftUI
import VisorKit

/// The switch that turns messages on or off at once, what it did last, and Check now.
struct HeartbeatStatusSection: View {
  @Environment(AppModel.self) private var app
  let store: HeartbeatStore

  var body: some View {
    Section {
      Toggle(isOn: Binding(get: { enabled }, set: toggle)) {
        VStack(alignment: .leading, spacing: 2) {
          Text("Message me on Discord")
          Text(store.checking ? "Checking now…" : status).font(.footnote).foregroundStyle(Palette.muted)
        }
      }

      Button("Check now", systemImage: "waveform.path.ecg") {
        Task { await app.attempt("Couldn't start a heartbeat check") { _ in try await store.check(app.client) } }
      }
      .disabled(store.dirty || store.saved?.revision == 0)
    } footer: {
      Text("Visor looks over your tickets, pull requests and calendar, and messages you when something needs you.")
    }
    .listRowBackground(Palette.panel)
  }

  private var enabled: Bool { store.saved?.settings["enabled"]?.bool ?? false }

  // Like the web's switch, it saves the form as it stands, so it takes effect at once.
  private func toggle(_ on: Bool) {
    Task {
      await app.attempt("Couldn't turn \(on ? "on" : "off") heartbeat messages") { _ in
        try await store.save(app.client, now: ["enabled": .bool(on)])
      }
    }
  }

  private var status: String {
    guard let saved = store.saved else { return "" }

    let last = saved.beats?.first.map {
      "Last check \(BotTime.text($0.at)): \(HeartbeatOutcome.text($0.outcome).lowercased())"
    }

    if !enabled { return last ?? "Off" }

    let settings = saved.settings

    if settings["windows"]?.array?.isEmpty != false || settings["days"]?.array?.isEmpty == true {
      return "On, but it never checks without hours or days"
    }

    let parts = [saved.nextAt.map { "Next check \(BotTime.text($0))" }, last].compactMap(\.self)

    return parts.isEmpty ? "On" : parts.joined(separator: " · ")
  }
}

/// The hours it may message in, and how often it checks and messages.
struct HeartbeatWhenSection: View {
  let store: HeartbeatStore

  var body: some View {
    Section {
      ForEach(Array(store.windows.enumerated()), id: \.offset) { index, window in
        HeartbeatWindowRow(window: window) { next in
          var windows = store.windows

          windows[index] = next
          store.setWindows(windows)
        }
      }
      .onDelete { offsets in
        var windows = store.windows

        windows.remove(atOffsets: offsets)
        store.setWindows(windows)
      }

      if store.windows.count < HeartbeatLimits.server.windows {
        Button("Add hours", systemImage: "plus") {
          store.setWindows(store.windows + [HeartbeatWindow(start: "09:00", end: "17:00")])
        }
      }

      pace("Check every", key: "everyMinutes", options: HeartbeatLimits.server.every, fallback: 30)
      pace("At most one message every", key: "quietMinutes", options: HeartbeatLimits.server.quiet, fallback: 120)
    } header: {
      HStack {
        Text("When")
        Spacer()
        Text((store.value("timeZone")?.string ?? "").replacing("_", with: " ")).textCase(nil)
      }
    } footer: {
      Text(footer)
    }
    .listRowBackground(Palette.panel)
  }

  private var footer: String {
    if store.windows.isEmpty { return "With no hours, it never checks." }

    if store.windows.contains(where: { $0.start >= $0.end }) { return "Each stretch has to end after it starts." }

    return "Swipe a stretch of hours to remove it."
  }

  private func pace(_ title: String, key: String, options: [Int], fallback: Int) -> some View {
    Picker(
      title,
      selection: Binding(
        get: { store.minutes(key, fallback: fallback) },
        set: { store.stage(key, .number(Double($0))) })
    ) {
      ForEach(options, id: \.self) { Text($0 < 60 ? "\($0) min" : "\($0 / 60) hr").tag($0) }
    }
  }
}

/// One stretch of the day, from and until.
struct HeartbeatWindowRow: View {
  let window: HeartbeatWindow
  let change: (HeartbeatWindow) -> Void

  var body: some View {
    HStack {
      Text("From").foregroundStyle(Palette.muted)
      DatePicker("From", selection: clock(\.start), displayedComponents: .hourAndMinute).labelsHidden()
      Spacer()
      Text("to").foregroundStyle(Palette.muted)
      DatePicker("Until", selection: clock(\.end), displayedComponents: .hourAndMinute).labelsHidden()
    }
  }

  private func clock(_ key: WritableKeyPath<HeartbeatWindow, String>) -> Binding<Date> {
    Binding(
      get: { WallClock.date(window[keyPath: key]) },
      set: { date in
        var next = window

        next[keyPath: key] = WallClock.text(date)
        change(next)
      })
  }
}

/// What the heartbeat looks over between checks.
struct HeartbeatWatchSection: View {
  let store: HeartbeatStore

  private static let sources = [
    ("tickets", "Tickets"), ("pulls", "Pull requests"), ("feedback", "Fix PR feedback"), ("calendar", "Calendar"),
  ]

  var body: some View {
    Section("Watch") {
      ForEach(Self.sources, id: \.0) { id, label in
        Toggle(label, isOn: Binding(get: { store.sources.contains(id) }, set: { set(id, $0) }))
      }
    }
    .listRowBackground(Palette.panel)
  }

  // Kept in the web's order, so turning one off and on again isn't a change.
  private func set(_ id: String, _ on: Bool) {
    let chosen = Self.sources.map(\.0).filter { $0 == id ? on : store.sources.contains($0) }

    store.stage("sources", .array(chosen.map(JSONValue.string)))
  }
}

/// HEARTBEAT.md: the owner's notes on what's worth a message.
struct HeartbeatInstructionsSection: View {
  let store: HeartbeatStore

  var body: some View {
    Section {
      TextEditor(
        text: Binding(
          get: { store.value("instructions")?.string ?? "" },
          set: { store.stage("instructions", .string($0)) })
      )
      .frame(minHeight: 220)
      .scrollContentBackground(.hidden)
    } header: {
      Text("HEARTBEAT.md")
    } footer: {
      Text("\(count.formatted()) of \(HeartbeatLimits.server.instructions.formatted()) characters")
        .foregroundStyle(count > HeartbeatLimits.server.instructions ? Palette.red : Palette.dim)
    }
    .listRowBackground(Palette.panel)
  }

  private var count: Int { (store.value("instructions")?.string ?? "").utf16.count }
}

/// The latest checks, newest first, with what each noticed.
struct HeartbeatChecksSection: View {
  let beats: [Heartbeat.Beat]

  var body: some View {
    if !beats.isEmpty {
      Section("Recent checks") {
        ForEach(beats, id: \.at) { beat in
          VStack(alignment: .leading, spacing: 3) {
            HStack {
              Text(HeartbeatOutcome.text(beat.outcome)).font(.body.weight(.medium))
              Spacer()
              Text(BotTime.text(beat.at)).font(.footnote).foregroundStyle(Palette.dim)
            }

            if let error = beat.error { Text(error).font(.footnote).foregroundStyle(Palette.red) }

            ForEach(beat.noticed ?? [], id: \.self) { Text($0).font(.footnote).foregroundStyle(Palette.muted) }
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
  }
}

enum HeartbeatOutcome {
  static func text(_ outcome: String) -> String {
    switch outcome {
    case "sent": "Sent a message"
    case "quiet": "Stayed quiet"
    case "nothing": "Nothing new"
    case "held": "Holding for later"
    case "failed": "Failed"
    case "skipped": "Skipped"
    default: outcome.capitalized
    }
  }
}
