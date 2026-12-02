import SwiftUI
import VisorKit

struct CalendarFilterMenu: View {
  let calendars: [CalendarInfo]
  @Binding var hiddenKeys: String

  static func hidden(_ keys: String) -> Set<String> { Set(keys.split(separator: "\n").map(String.init)) }

  var body: some View {
    Menu {
      Section("Calendars") {
        ForEach(offered, id: \.key) { calendar in
          Toggle(calendar.name, isOn: shows(calendar.key)).menuActionDismissBehavior(.disabled)
        }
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

  private var anyHidden: Bool { offered.contains { hidden.contains($0.key) } }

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
