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
          Toggle(kind.label, isOn: shows(kind.id)).keepsMenuOpen()
        }
      }

      Section("Calendars") {
        ForEach(offered, id: \.key) { calendar in
          Toggle(calendar.name, isOn: shows(calendar.key)).keepsMenuOpen()
        }
      }

      if !schedules.isEmpty {
        Section("Schedules") {
          ForEach(schedules) { cron in
            Toggle(cron.title, isOn: shows(PlannedItem.cronKey(cron.id))).keepsMenuOpen()
          }
        }
        .disabled(hidden.contains("run"))
      }

      if anyHidden {
        Button("Show all", systemImage: "eye") { hiddenKeys = "" }
      }
    } label: {
      FilterLabel(title: "Filter calendars", active: anyHidden)
    }
    .accessibilityIdentifier("calendar-filter")
  }

  var offered: [CalendarInfo] { calendars.filter { $0.hidden != true } }

  var hidden: Set<String> { Self.hidden(hiddenKeys) }

  var anyHidden: Bool {
    let keys = PlannedItem.kinds.map(\.id) + offered.map(\.key) + schedules.map { PlannedItem.cronKey($0.id) }

    return keys.contains { hidden.contains($0) }
  }

  func shows(_ key: String) -> Binding<Bool> {
    Binding(
      get: { !hidden.contains(key) },
      set: { shown in
        var next = hidden

        if shown { next.remove(key) } else { next.insert(key) }

        hiddenKeys = next.sorted().joined(separator: "\n")
      })
  }
}
