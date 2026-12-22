import SwiftUI
import VisorKit

struct HeartbeatSections: View {
  let store: HeartbeatStore

  var body: some View {
    HeartbeatStatusSection(store: store)
    HeartbeatWhenSection(store: store)
    HeartbeatWatchSection(store: store)
    HeartbeatInstructionsSection(store: store)
    HeartbeatChecksSection(beats: store.saved?.beats ?? [])
  }
}

private struct HeartbeatStatusSection: View {
  @Environment(AppModel.self) private var app
  let store: HeartbeatStore

  var body: some View {
    BotHeading(
      title: "Heartbeat",
      about:
        "Visor looks over your tickets, pull requests and calendar, and messages you when something needs you.")

    Section {
      Toggle(isOn: Binding(get: { enabled }, set: toggle)) {
        Text("Message me on Discord")
        if !status.isEmpty { Text(status) }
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

private struct HeartbeatWhenSection: View {
  let store: HeartbeatStore

  var body: some View {
    Section {
      VStack(alignment: .leading, spacing: Space.xs) {
        Text("Days")
        DayChips(days: Binding(get: { store.days }, set: { store.setDays($0) }))
      }
      .padding(.vertical, Space.xxs)

      LabeledContent("Hours") {
        VStack(alignment: .trailing, spacing: Space.xs) {
          ForEach(Array(store.windows.enumerated()), id: \.offset) { index, window in
            HeartbeatWindowRow(window: window, index: index, remove: { store.removeWindow(at: index) }) {
              store.changeWindow(at: index, to: $0)
            }
          }

          if store.windows.count < HeartbeatLimits.server.windows {
            Button("Add hours") {
              let window = HeartbeatLimits.server.defaults.window

              store.setWindows(store.windows + [HeartbeatWindow(start: window.start, end: window.end)])
            }
            .buttonStyle(BoardButtonStyle())
          }
        }
      }

      pace(
        "Check every", key: .everyMinutes, options: HeartbeatLimits.server.every,
        fallback: HeartbeatLimits.server.defaults.every)
      pace(
        "At most one message every", key: .quietMinutes, options: HeartbeatLimits.server.quiet,
        fallback: HeartbeatLimits.server.defaults.quiet)
    } header: {
      HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
        Text("When")
        Text((store.value(.timeZone)?.string ?? "").replacing("_", with: " "))
          .font(.system(size: 13, weight: .regular)).foregroundStyle(Palette.dim)
      }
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
      .menuChoices()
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
  let index: Int
  let remove: () -> Void
  let change: (HeartbeatWindow) -> Void

  var body: some View {
    HStack(spacing: Space.xs) {
      ClockField(label: "From, hours \(index + 1)", time: clock(\.start))
      Text("to").foregroundStyle(Palette.dim)
      ClockField(label: "Until, hours \(index + 1)", time: clock(\.end))

      Button("Remove hours \(index + 1)", systemImage: "xmark", action: remove)
        .labelStyle(QuietIconLabel())
        .buttonStyle(QuietButtonStyle())
        .hint("Remove hours")
    }
    .fixedSize()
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

private struct HeartbeatWatchSection: View {
  let store: HeartbeatStore

  var body: some View {
    Section("Watch") {
      ForEach(HeartbeatLimits.server.sources, id: \.id) { source in
        Toggle(source.label, isOn: Binding(get: { store.sources.contains(source.id) }, set: { set(source.id, $0) }))
      }
    }
    .settingsSpan()

    Section {
      MacModelField(
        model: Binding(
          get: { ChosenModel(store.value(.model)) }, set: { store.stage(.model, $0?.json ?? .null) }),
        fast: Binding(get: { store.value(.fast)?.bool == true }, set: { store.stage(.fast, .bool($0)) }),
        purpose: "For heartbeat checks", chosen: "Checks start on this model.",
        fallback: "Checks use your default model."
      )
      .padding(.vertical, Space.xs)
    }
    .settingsSpan()
  }

  private func set(_ id: String, _ on: Bool) {
    let chosen = HeartbeatLimits.server.sources.map(\.id).filter { $0 == id ? on : store.sources.contains($0) }

    store.stage(.sources, .array(chosen.map(JSONValue.string)))
  }
}

private struct HeartbeatInstructionsSection: View {
  let store: HeartbeatStore

  var body: some View {
    Section {
      MarkdownEditor(
        "HEARTBEAT.md",
        text: Binding(
          get: { store.value(.instructions)?.string ?? "" },
          set: { store.stage(.instructions, .string($0)) }),
        prompt: "What Visor checks on each heartbeat", limit: HeartbeatLimits.server.instructions,
        height: .grows(min: 220, max: 560)
      )
      .padding(.vertical, Space.xs)
    }
    .settingsSpan()
  }
}

private struct HeartbeatChecksSection: View {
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
