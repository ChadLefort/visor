import SwiftUI
import VisorKit

struct SwitchRow: Identifiable {
  enum Mark {
    case symbol(String)
    case image(NSImage)
  }

  let id: String
  let name: String
  let about: String?
  let isOn: Bool
  var mark: Mark?
}

struct SwitchRows: View {
  let rows: [SwitchRow]
  let turn: (String, Bool) -> Void
  let arrange: ([String]) -> Void
  @State private var reorder = Reorder()

  var body: some View {
    let order = rows.map(\.id)
    let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)

    VStack(spacing: 0) {
      ForEach(reorder.arranged(rows, id: \.id)) { row in
        line(row)
          .contentShape(.rect)
          .contentShape(.focusEffect, shape)
          .focusable()
          .onKeyPress(keys: [.upArrow, .downArrow]) { press in
            guard press.modifiers.contains(.option),
              let place = Order.stepPlacement([order], row.id, by: press.key == .upArrow ? -1 : 1),
              let moved = Order.moveWithin([order], row.id, place)?.first
            else { return .ignored }

            arrange(moved)

            return .handled
          }
          .reorderItem(row.id, shape: AnyShape(shape))
      }
    }
    .reorderArea(reorder, order: order, axis: .vertical) { arrange($0) }
  }

  private func line(_ row: SwitchRow) -> some View {
    HStack(spacing: Space.sm) {
      DragHandle()

      if let mark = row.mark {
        Group {
          switch mark {
          case .symbol(let name): Image(systemName: name).font(.system(size: 15)).foregroundStyle(Palette.muted)
          case .image(let image): MenuMark(image: image, size: 18)
          }
        }
        .frame(width: 22)
        .accessibilityHidden(true)
      }

      VStack(alignment: .leading, spacing: 2) {
        Text(row.name).font(.system(size: 15, weight: .medium)).foregroundStyle(row.isOn ? Palette.text : Palette.muted)

        if let about = row.about {
          Text(about).font(.system(size: 13)).foregroundStyle(Palette.muted).fixedSize(
            horizontal: false, vertical: true)
        }
      }

      Spacer(minLength: Space.sm)

      Toggle(row.name, isOn: Binding(get: { row.isOn }, set: { turn(row.id, $0) }))
        .labelsHidden()
        .toggleStyle(BoardSwitchStyle())
    }
    .padding(.vertical, Space.xxs)
    .frame(minHeight: row.about == nil ? 48 : 60)
  }
}
