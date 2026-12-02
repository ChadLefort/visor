import SwiftUI
import VisorKit

struct CalendarFilterMenu: View {
  @Environment(AppModel.self) private var app
  let calendars: [CalendarInfo]
  @Binding var hiding: [String: Bool]
  let changed: () async -> Void

  var body: some View {
    Menu {
      Section("Calendars") {
        ForEach(calendars, id: \.key) { calendar in
          Toggle(calendar.name, isOn: shows(calendar)).menuActionDismissBehavior(.disabled)
        }
      }

      if anyHidden {
        Button("Show all", systemImage: "eye") { write(calendars.map(\.key), shown: true) { _ in [] } }
      }
    } label: {
      Label("Filter calendars", systemImage: "line.3.horizontal.decrease")
        .foregroundStyle(anyHidden ? Palette.accent : Palette.text)
    }
    .accessibilityIdentifier("calendar-filter")
  }

  private var anyHidden: Bool { calendars.contains { isHidden($0) } }

  private func isHidden(_ calendar: CalendarInfo) -> Bool { hiding[calendar.key] ?? calendar.hidden ?? false }

  private func shows(_ calendar: CalendarInfo) -> Binding<Bool> {
    Binding(
      get: { !isHidden(calendar) },
      set: { shown in
        write([calendar.key], shown: shown) {
          CalendarInfo.hidden($0, showing: calendar.key, shown, calendars: calendars)
        }
      })
  }

  private func write(_ keys: [String], shown: Bool, _ change: @escaping @Sendable ([String]) -> [String]) {
    for key in keys { hiding[key] = !shown }

    Task {
      _ = await app.attempt("Couldn't change which calendars show") { try await $0.changeHiddenCalendars(change) }
      await changed()

      for key in keys { hiding[key] = nil }
    }
  }
}
