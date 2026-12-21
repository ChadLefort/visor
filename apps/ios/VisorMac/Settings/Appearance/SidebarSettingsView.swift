import SwiftUI
import VisorKit

struct SidebarSettingsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var reorder = Reorder()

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
        ForEach(reorder.arranged(rows, id: String.init), id: \.self) { at in
          Group {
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
          .reorderItem(String(at))
          .focusable()
          .onKeyPress(keys: [.upArrow, .downArrow]) { press in
            guard press.modifiers == .option else { return .ignored }

            move(at, by: press.key == .upArrow ? -1 : 1, in: rows)

            return .handled
          }
          .settingsRowHeight(Place(view: order[at]) == nil ? 54 : 65)
        }
      }
      .listRowBackground(Palette.panel)

      Section {
        HStack(spacing: Space.xs) {
          Text("Keyboard: focus a row, then ⌥↑ or ⌥↓ to move it.").font(.system(size: 14))
            .foregroundStyle(Palette.dim)

          Spacer(minLength: Space.md)

          Button("Add divider", systemImage: "plus") { save(order: order + [Rail.divider]) }
          Button("Reset to default") {
            Task { await store.save(app.queries, remove: [.sidebarOrder, .sidebarOff]) }
          }
        }
        .font(.system(size: 14, weight: .medium))
        .buttonStyle(QuietButtonStyle())
      }
      .settingsBare()
    }
    .reorderArea(reorder, order: rows.map(String.init), axis: .vertical) { dropped in
      await commit(dropped.compactMap(Int.init))
    }
  }

  private var order: [String] { store.railOrder }

  private func listed(_ entry: String) -> Bool {
    entry == Rail.divider
      || Place(view: entry).map { $0 != .home && !Rail.phoneOnly(entry) } == true
  }

  private var off: [String] { store.railOff }

  private func row(_ place: Place, locked: Bool) -> some View {
    let on = locked || !place.isOff(off)

    return HStack(spacing: Space.sm) {
      DragHandle()
      RowIcon(symbol: place.symbol, size: 24, mark: place.mark, dimmed: !on)

      VStack(alignment: .leading, spacing: 2) {
        Text(place.title).font(.system(size: 16, weight: .medium)).foregroundStyle(on ? Palette.text : Palette.muted)

        if let note = place.view.flatMap(Rail.note) {
          Text(note).font(.system(size: 14)).foregroundStyle(Palette.muted)
        }
      }

      Spacer(minLength: Space.md)

      if locked {
        Text("Always on").font(.system(size: 14)).foregroundStyle(Palette.dim)
      } else if let view = place.view {
        Toggle(
          place.title, isOn: Binding(get: { on }, set: { on in Task { await store.turn(view, on: on, app: app) } })
        )
        .labelsHidden()
        .toggleStyle(BoardSwitchStyle())
      }
    }
  }

  private func divider(remove: @escaping () -> Void) -> some View {
    HStack(spacing: Space.sm) {
      DragHandle()
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)
      Text("Divider").font(.system(size: 12)).foregroundStyle(Palette.dim)
      Rectangle().fill(Palette.borderSubtle).frame(height: 1)

      Button("Remove divider", systemImage: "xmark", action: remove)
        .labelStyle(.iconOnly)
        .buttonStyle(HoverRowStyle(radius: 6))
        .font(.system(size: 12, weight: .medium))
        .foregroundStyle(Palette.muted)
        .frame(width: 24, height: 24)
        .contentShape(.rect)
        .hint("Remove divider")
    }
  }

  private func save(order: [String]) {
    Task { await store.saveRail(order, app: app) }
  }

  private func move(_ at: Int, by step: Int, in rows: [Int]) {
    guard let from = rows.firstIndex(of: at), rows.indices.contains(from + step) else { return }

    var moved = rows
    moved.swapAt(from, from + step)
    Task { await commit(moved) }
  }

  private func commit(_ moved: [Int]) async {
    Haptics.alignment()
    await store.saveRail(Rail.rebuilt(order, rows: moved, listed: listed), app: app)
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
