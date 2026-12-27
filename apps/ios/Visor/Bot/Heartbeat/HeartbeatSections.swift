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
    Section {
      Toggle(isOn: Binding(get: { enabled }, set: toggle)) {
        VStack(alignment: .leading, spacing: 2) {
          Text("Message me on Discord")
          Text(status).font(.footnote).foregroundStyle(Palette.muted)
        }
      }

      Button {
        Task { await app.attempt("Couldn't start a heartbeat check") { try await store.check($0) } }
      } label: {
        Label {
          Text("Check now")
        } icon: {
          BrandMark.heartbeat.image.resizable().scaledToFit().frame(width: 20, height: 20)
        }
      }
      .disabled(store.dirty || store.saved?.revision == 0)
    }
    .listRowBackground(Palette.panel)
  }

  private var enabled: Bool { store.savedValue(.enabled)?.bool ?? false }

  private var status: String { store.checking ? "Checking now…" : store.saved?.status ?? "" }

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
      ForEach(Array(store.windows.enumerated()), id: \.offset) { index, window in
        HeartbeatWindowRow(window: window) { store.changeWindow(at: index, to: $0) }
          .pointerMenu {
            Button("Remove hours", systemImage: "trash", role: .destructive) { store.removeWindow(at: index) }
          }
      }
      .onDelete { offsets in
        var windows = store.windows

        windows.remove(atOffsets: offsets)
        store.setWindows(windows)
      }

      if store.windows.count < HeartbeatLimits.server.windows {
        Button("Add hours", systemImage: "plus") {
          let window = HeartbeatLimits.server.defaults.window

          store.setWindows(store.windows + [HeartbeatWindow(start: window.start, end: window.end)])
        }
      }

      pace(
        "Check every", key: .everyMinutes, options: HeartbeatLimits.server.every,
        fallback: HeartbeatLimits.server.defaults.every)
      pace(
        "At most one message every", key: .quietMinutes, options: HeartbeatLimits.server.quiet,
        fallback: HeartbeatLimits.server.defaults.quiet)
    } header: {
      HStack {
        Text("When")
        Spacer()
        Text((store.value(.timeZone)?.string ?? "").replacing("_", with: " ")).textCase(nil)
      }
    } footer: {
      if let footer { Text(footer) }
    }
    .listRowBackground(Palette.panel)
  }

  private var footer: String? {
    if store.windows.isEmpty { return "With no hours, it never checks." }

    if store.value(.days)?.array?.isEmpty == true { return "With no days, it never checks." }

    return store.windows.allSatisfy(\.ordered) ? nil : "Each stretch has to end after it starts."
  }

  private func pace(_ title: String, key: HeartbeatSetting, options: [Int], fallback: Int) -> some View {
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

private struct HeartbeatWatchSection: View {
  let store: HeartbeatStore

  var body: some View {
    Section("Watch") {
      ForEach(HeartbeatLimits.server.sources, id: \.id) { source in
        Toggle(source.label, isOn: Binding(get: { store.sources.contains(source.id) }, set: { set(source.id, $0) }))
      }
    }
    .listRowBackground(Palette.panel)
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
      TextEditor(
        text: Binding(
          get: { store.value(.instructions)?.string ?? "" },
          set: { store.stage(.instructions, .string($0)) })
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

  private var count: Int { (store.value(.instructions)?.string ?? "").utf16.count }
}

private struct HeartbeatChecksSection: View {
  let beats: [Heartbeat.Beat]

  var body: some View {
    if !beats.isEmpty {
      Section("Recent checks") {
        ForEach(beats, id: \.at) { beat in
          VStack(alignment: .leading, spacing: 3) {
            HStack {
              Text(HeartbeatOutcome.text(beat.outcome)).font(.body.weight(.medium))
              Spacer()
              Text(beat.when).font(.footnote).foregroundStyle(Palette.dim)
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
