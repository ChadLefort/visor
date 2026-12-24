import SwiftUI
import VisorKit

struct ConversationCardRow<Label: View>: View {
  @Environment(\.conversationRowMenu) private var menu
  @Environment(\.conversationPromptHost) private var promptHost
  let item: Ticket
  @ViewBuilder let label: Label

  var body: some View {
    let steps = menu?.steps(item.key) ?? []

    label
      .frame(maxWidth: .infinity, minHeight: ConversationRowLabel.height, alignment: .leading)
      .contentShape(.rect)
      .accessibilityActions {
        ForEach(steps) { Button($0.label, action: $0.run) }
      }
      .itemActions {
        if let menu, menu.picked.count > 1, menu.picked.contains(item.key) {
          BulkMenuItems(picker: menu.picker)
        } else {
          ConversationActionItems(item: item, steps: steps) { promptHost?.ask($0, for: item, on: item.key) }
        }
      } preview: {
        ConversationGlance(item: item)
      }
      .conversationPromptAnchor(item.key)
      .tag(item.key)
  }
}

struct CardRows<Row: View>: View {
  @Environment(\.conversationRowMenu) private var menu
  let items: [Ticket]
  var places: RowPlaces?
  var continues = false
  var headed = true
  @ViewBuilder let row: (Ticket) -> Row

  var body: some View {
    let keys = items.map(\.key)

    if let places {
      rows(draggable: true).onMove { from, offset in
        guard let held = from.first.map({ keys[$0] }) else { return }

        if places.drop(held, at: offset, among: keys) { Haptics.alignment() }
      }
    } else {
      rows(draggable: false)
    }
  }

  private func rows(draggable: Bool) -> some DynamicViewContent {
    ForEach(items) { item in
      Group {
        if draggable { row(item).listDragItem(item.key) } else { row(item) }
      }
      .cardRow(
        first: !headed && item.id == items.first?.id, last: !continues && item.id == items.last?.id,
        chosen: menu?.picked.contains(item.key) ?? false
      )
      .opensConversationRow(item.key)
    }
  }
}

extension RowPlaces {
  func pin(_ held: String) -> Bool {
    guard let landing = pinLanding(held) else { return false }

    landing.drop()

    return true
  }

  func drop(_ held: String, at offset: Int, among slots: [String]) -> Bool {
    let placement =
      slots.indices.contains(offset)
      ? Order.Placement(target: slots[offset], place: .before)
      : slots.last.map { Order.Placement(target: $0, place: .after) }

    guard let placement, placement.target != held, slots.firstIndex(of: held).map({ offset != $0 + 1 }) ?? true,
      Order.rowDrop(pinned, sections, held, onto: placement.target) != nil
    else { return false }

    moves.move(held, placement, pinned: pinned.contains(placement.target), app: app)

    return true
  }
}

struct ConversationRowLabel: View {
  static let height = Space.xxxl + Space.sm
  static let iconWidth: CGFloat = 20

  static func snoozed(_ until: Date) -> String { "Snoozed until \(ConversationRow.when(until))" }

  let item: Ticket
  var status: String?
  var icon: String?

  var body: some View {
    HStack(spacing: 14) {
      Group {
        if let icon {
          Image(systemName: icon).font(.system(size: 16)).foregroundStyle(Palette.dim)
        } else {
          StatusIcon(ticket: item)
        }
      }
      .frame(width: Self.iconWidth)

      RowTitle(
        title: item.summary,
        detail: [item.shownKey, status ?? item.statusLine].compactMap { $0 }.joined(separator: " · "))

      Spacer(minLength: Space.md)
    }
    .help(item.summary)
  }
}

struct RowTitle: View {
  let title: String
  var detail = ""

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      Text(title).font(.system(size: 14.5)).foregroundStyle(Palette.text)

      if !detail.isEmpty {
        Text(detail).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
      }
    }
    .lineLimit(1)
  }
}
