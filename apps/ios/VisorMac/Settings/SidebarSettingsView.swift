import SwiftUI
import VisorKit

struct SidebarSettingsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  var body: some View {
    let order = order
    let rows = order.indices.filter { listed(order[$0]) }

    SettingsList {
      Section {
        row(.home, locked: true)

        ForEach(rows, id: \.self) { at in
          if let place = Place(view: order[at]) {
            row(place, locked: Rail.locked(order[at]))
          } else {
            divider {
              var next = order
              next.remove(at: at)
              save(order: next)
            }
          }
        }
        .onMove { from, to in
          var moved = rows
          moved.move(fromOffsets: from, toOffset: to)
          Haptics.alignment()
          Task { await store.saveRail(Rail.rebuilt(order, rows: moved, listed: listed), app: app) }
        }
      } header: {
        Text("Rail")
      } footer: {
        Text("Drag to reorder. Turning a feature off hides it everywhere and stops its reminders.")
      }
      .listRowBackground(Palette.panel)

      Section {
        Button("Add divider", systemImage: "plus") { save(order: order + [Rail.divider]) }
        Button("Reset to default", systemImage: "arrow.counterclockwise") {
          Task { await store.save(app.client, remove: [.sidebarOrder, .sidebarOff]) }
        }
        .disabled(store.value(.sidebarOrder) == nil && off.isEmpty)
      }
      .listRowBackground(Palette.panel)
    }
  }

  private var order: [String] { store.railOrder }

  private func listed(_ entry: String) -> Bool {
    entry == Rail.divider
      || Place(view: entry).map { $0 != .home && ($0 != .terminal || Terminals.havePlace) } == true
  }

  private var off: [String] { store.railOff }

  private func row(_ place: Place, locked: Bool) -> some View {
    let on = locked || !place.isOff(off)

    return HStack(spacing: Space.sm) {
      DragHandle(shown: place != .home)
      RowIcon(symbol: place.symbol, size: 24, mark: place.mark, dimmed: !on)

      VStack(alignment: .leading, spacing: 2) {
        Text(place.title).foregroundStyle(on ? Palette.text : Palette.muted)

        if let note = place.view.flatMap(Rail.note) {
          Text(note).font(.system(size: 12)).foregroundStyle(Palette.dim)
        }
      }

      Spacer(minLength: Space.md)

      if locked {
        Text("Always on").font(.system(size: 12)).foregroundStyle(Palette.dim)
      } else if let view = place.view {
        Toggle(
          place.title, isOn: Binding(get: { on }, set: { on in Task { await store.turn(view, on: on, app: app) } })
        )
        .labelsHidden()
        .toggleStyle(BoardSwitchStyle())
      }
    }
    .padding(.vertical, Space.xxs)
    .moveDisabled(place == .home)
  }

  private func divider(remove: @escaping () -> Void) -> some View {
    HStack(spacing: Space.sm) {
      DragHandle(shown: true)
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)
      Text("Divider").font(.system(size: 12)).foregroundStyle(Palette.dim)
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)

      Button("Remove divider", systemImage: "xmark.circle.fill", action: remove)
        .labelStyle(.iconOnly)
        .buttonStyle(.borderless)
        .foregroundStyle(Palette.dim)
    }
    .frame(minHeight: Space.xl)
  }

  private func save(order: [String]) {
    Task { await store.saveRail(order, app: app) }
  }
}

private struct DragHandle: View {
  let shown: Bool

  var body: some View {
    Image(systemName: "line.3.horizontal")
      .font(.system(size: 12, weight: .medium))
      .foregroundStyle(Palette.dim)
      .opacity(shown ? 1 : 0)
      .frame(width: 16)
      .accessibilityHidden(true)
  }
}
