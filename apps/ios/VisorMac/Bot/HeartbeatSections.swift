import SwiftUI
import VisorKit

struct HeartbeatStatusSection: View {
  @Environment(AppModel.self) private var app
  let store: HeartbeatStore

  var body: some View {
    Section {
      Toggle(isOn: Binding(get: { enabled }, set: toggle)) {
        Text("Message me on Discord")
        if enabled || store.checking, !status.isEmpty { Text(status) }
      }

      LabeledContent {
        Button("Check now") {
          Task { await app.attempt("Couldn't start a heartbeat check") { try await store.check($0) } }
        }
        .buttonStyle(BoardButtonStyle())
        .disabled(waiting != nil)
        .help(waiting ?? "Check once now")
      } label: {
        Text("Last check")
        Text(waiting.map { "\(last) · \($0)" } ?? last)
      }
    } header: {
      Text("Heartbeat")
    }
  }

  private var enabled: Bool { store.savedValue(.enabled)?.bool ?? false }

  private var waiting: String? {
    if store.saved?.revision == 0 { return "Save the settings first" }

    return store.dirty ? "Save your changes first" : nil
  }

  private var status: String { store.checking ? "Checking now…" : store.saved?.status ?? "" }

  private var last: String {
    guard let beat = store.saved?.beats?.first else { return "None yet" }

    return "\(HeartbeatOutcome.text(beat.outcome)) · \(beat.when)"
  }

  private func toggle(_ on: Bool) {
    Task {
      await app.attempt("Couldn't turn \(on ? "on" : "off") heartbeat messages") {
        try await store.save($0, now: [.enabled: .bool(on)])
      }
    }
  }
}

struct HeartbeatWhenSection: View {
  let store: HeartbeatStore

  var body: some View {
    Section {
      LabeledContent("Time zone", value: (store.value(.timeZone)?.string ?? "").replacing("_", with: " "))

      ForEach(Array(store.windows.enumerated()), id: \.offset) { index, window in
        HeartbeatWindowRow(
          window: window, title: store.windows.count == 1 ? "Hours" : "Hours \(index + 1)",
          remove: { remove(at: index) }
        ) { next in
          var windows = store.windows

          windows[index] = next
          store.setWindows(windows)
        }
      }

      if store.windows.count < HeartbeatLimits.server.windows {
        LabeledContent {
          Button("Add hours") {
            let window = HeartbeatLimits.server.defaults.window

            store.setWindows(store.windows + [HeartbeatWindow(start: window.start, end: window.end)])
          }
          .buttonStyle(BoardButtonStyle())
        } label: {
          Text("More hours")
          Text("Another stretch of the day to check in")
        }
      }

      pace(
        "Check every", key: .everyMinutes, options: HeartbeatLimits.server.every,
        fallback: HeartbeatLimits.server.defaults.every)
      pace(
        "At most one message every", key: .quietMinutes, options: HeartbeatLimits.server.quiet,
        fallback: HeartbeatLimits.server.defaults.quiet)
    } header: {
      Text("When")
    } footer: {
      if let footer { Text(footer) }
    }
    .settingsSpan()
  }

  private var footer: String? {
    if store.windows.isEmpty { return "With no hours, it never checks." }

    if store.value(.days)?.array?.isEmpty == true { return "With no days, it never checks." }

    return store.windows.allSatisfy(\.ordered) ? nil : "Each stretch has to end after it starts."
  }

  private func remove(at index: Int) {
    var windows = store.windows

    windows.remove(at: index)
    store.setWindows(windows)
  }

  private func pace(_ title: String, key: HeartbeatSetting, options: [Int], fallback: Int) -> some View {
    let chosen = store.minutes(key, fallback: fallback)

    return LabeledContent(title) {
      Menu {
        Picker(title, selection: Binding(get: { chosen }, set: { store.stage(key, .number(Double($0))) })) {
          ForEach(options, id: \.self) { Text(Self.length($0)).tag($0) }
        }
        .pickerStyle(.inline)
        .labelsHidden()
      } label: {
        HStack(spacing: Space.xs) {
          Text(Self.length(chosen))
          Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
        }
      }
      .menuStyle(.button)
      .menuIndicator(.hidden)
      .buttonStyle(PopupButtonStyle())
      .fixedSize()
    }
  }

  private static func length(_ minutes: Int) -> String { minutes < 60 ? "\(minutes) min" : "\(minutes / 60) hr" }
}

private struct PopupButtonStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 13.5))
      .foregroundStyle(Palette.text)
      .padding(.horizontal, 12)
      .frame(height: 32)
      .background(Palette.text.opacity(configuration.isPressed ? 0.1 : 0.06), in: .rect(cornerRadius: 10))
      .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.text.opacity(0.1)) }
      .contentShape(.rect(cornerRadius: 10))
  }
}

struct HeartbeatWindowRow: View {
  let window: HeartbeatWindow
  let title: String
  let remove: () -> Void
  let change: (HeartbeatWindow) -> Void

  var body: some View {
    LabeledContent {
      HStack(spacing: Space.xs) {
        ClockField(label: "From", time: clock(\.start))
        Text("to").foregroundStyle(Palette.dim)
        ClockField(label: "Until", time: clock(\.end))

        Button("Remove hours", systemImage: "minus.circle", action: remove)
          .labelStyle(.iconOnly)
          .buttonStyle(.borderless)
          .foregroundStyle(Palette.muted)
          .help("Remove hours")
      }
      .fixedSize()
    } label: {
      Text(title)
    }
    .itemActions {
      Button("Remove hours", systemImage: "trash", role: .destructive, action: remove)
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

struct HeartbeatWatchSection: View {
  let store: HeartbeatStore

  var body: some View {
    Section("Watch") {
      ForEach(HeartbeatLimits.server.sources, id: \.id) { source in
        Toggle(source.label, isOn: Binding(get: { store.sources.contains(source.id) }, set: { set(source.id, $0) }))
      }
    }
    .settingsSpan()
  }

  private func set(_ id: String, _ on: Bool) {
    let chosen = HeartbeatLimits.server.sources.map(\.id).filter { $0 == id ? on : store.sources.contains($0) }

    store.stage(.sources, .array(chosen.map(JSONValue.string)))
  }
}

struct HeartbeatInstructionsSection: View {
  let store: HeartbeatStore

  var body: some View {
    Section {
      TextEditor(
        text: Binding(
          get: { store.value(.instructions)?.string ?? "" },
          set: { store.stage(.instructions, .string($0)) })
      )
      .font(.mono(13))
      .scrollContentBackground(.hidden)
      .padding(Space.sm)
      .frame(minHeight: 220)
      .background(Palette.text.opacity(0.04), in: .rect(cornerRadius: Space.rowRadius))
      .overlay { RoundedRectangle(cornerRadius: Space.rowRadius).strokeBorder(Palette.text.opacity(0.08)) }
      .padding(.vertical, Space.xs)
    } header: {
      Text("HEARTBEAT.md")
    } footer: {
      Text("\(count.formatted()) of \(HeartbeatLimits.server.instructions.formatted()) characters")
        .foregroundStyle(count > HeartbeatLimits.server.instructions ? Palette.red : Palette.dim)
    }
    .settingsSpan()
  }

  private var count: Int { (store.value(.instructions)?.string ?? "").utf16.count }
}

struct HeartbeatChecksSection: View {
  let beats: [Heartbeat.Beat]

  var body: some View {
    if !beats.isEmpty {
      Section("Recent checks") {
        ForEach(beats, id: \.at) { beat in
          LabeledContent {
            Text(beat.when).monospacedDigit()
          } label: {
            Text(HeartbeatOutcome.text(beat.outcome))

            if let error = beat.error { Text(error) }

            ForEach(beat.noticed ?? [], id: \.self) { Text($0) }
          }
        }
      }
      .settingsSpan()
    }
  }
}
