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
        Text("Turning a feature off hides it everywhere and stops its reminders.")
          .font(.system(size: 14))
          .foregroundStyle(Palette.muted)
      }
      .settingsBare()

      Section {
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
      }
      .listRowBackground(Palette.panel)

      Section {
        HStack(spacing: Space.xs) {
          Text("Drag a row to move it.").font(.system(size: 14)).foregroundStyle(Palette.muted)

          Spacer(minLength: Space.md)

          Button("Add divider", systemImage: "plus") { save(order: order + [Rail.divider]) }
          Button("Reset to default") {
            Task { await store.save(app.client, remove: [.sidebarOrder, .sidebarOff]) }
          }
          .disabled(store.value(.sidebarOrder) == nil && off.isEmpty)
        }
        .font(.system(size: 14, weight: .medium))
        .buttonStyle(QuietButtonStyle())
      }
      .settingsBare()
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
      DragHandle()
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
  }

  private func divider(remove: @escaping () -> Void) -> some View {
    HStack(spacing: Space.sm) {
      DragHandle()
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)
      Text("Divider").font(.system(size: 12)).foregroundStyle(Palette.dim)
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)

      Button("Remove divider", systemImage: "xmark", action: remove)
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .font(.system(size: 12, weight: .medium))
        .foregroundStyle(Palette.muted)
        .frame(width: 24, height: 24)
        .contentShape(.rect)
    }
    .frame(minHeight: Space.xl)
  }

  private func save(order: [String]) {
    Task { await store.saveRail(order, app: app) }
  }
}

private struct DragHandle: View {
  var body: some View {
    VStack(spacing: 2.5) {
      ForEach(0..<3, id: \.self) { _ in
        HStack(spacing: 2.5) {
          Circle().frame(width: 2.5, height: 2.5)
          Circle().frame(width: 2.5, height: 2.5)
        }
      }
    }
    .foregroundStyle(Palette.dim)
    .frame(width: 16)
    .accessibilityHidden(true)
  }
}
