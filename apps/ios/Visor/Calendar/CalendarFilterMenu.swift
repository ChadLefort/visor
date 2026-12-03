import SwiftUI
import VisorKit

struct CalendarFilterMenu: View {
  let calendars: [CalendarInfo]
  let schedules: [Cron]
  @Binding var hiddenKeys: String

  static func hidden(_ keys: String) -> Set<String> { Set(keys.split(separator: "\n").map(String.init)) }

  var body: some View {
    Menu {
      Section("Kinds") {
        ForEach(PlannedItem.kinds) { kind in
          Toggle(kind.label, isOn: shows(kind.id)).menuActionDismissBehavior(.disabled)
        }
      }

      Section("Calendars") {
        ForEach(offered, id: \.key) { calendar in
          Toggle(calendar.name, isOn: shows(calendar.key)).menuActionDismissBehavior(.disabled)
        }
      }

      if !schedules.isEmpty {
        Section("Schedules") {
          ForEach(schedules) { cron in
            Toggle(cron.title, isOn: shows(PlannedItem.cronKey(cron.id))).menuActionDismissBehavior(.disabled)
          }
        }
        .disabled(hidden.contains("run"))
      }

      if anyHidden {
        Button("Show all", systemImage: "eye") { hiddenKeys = "" }
      }
    } label: {
      Label("Filter calendars", systemImage: "line.3.horizontal.decrease")
        .foregroundStyle(anyHidden ? Palette.accent : Palette.text)
    }
    .accessibilityIdentifier("calendar-filter")
  }

  private var offered: [CalendarInfo] { calendars.filter { $0.hidden != true } }

  private var hidden: Set<String> { Self.hidden(hiddenKeys) }

  private var anyHidden: Bool {
    let keys = PlannedItem.kinds.map(\.id) + offered.map(\.key) + schedules.map { PlannedItem.cronKey($0.id) }

    return keys.contains { hidden.contains($0) }
  }

  private func shows(_ key: String) -> Binding<Bool> {
    Binding(
      get: { !hidden.contains(key) },
      set: { shown in
        var next = hidden

        if shown { next.remove(key) } else { next.insert(key) }

        hiddenKeys = next.sorted().joined(separator: "\n")
      })
  }
}
