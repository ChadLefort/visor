import AppKit
import SwiftUI
import VisorKit

struct ContainersTable: View {
  static let row: CGFloat = 44
  static let head = ContainersHeader.height + top
  private static let top: CGFloat = 5

  let items: [ContainerItem]
  let showsHost: Bool
  let scrolls: Bool
  let inspect: (ContainerItem) -> Void
  let openHost: (String) -> Void
  @Environment(\.appearsActive) private var active
  @State private var focus = PageRowsFocus()
  @State private var selected: ContainerItem.ID?
  @State private var width: CGFloat = 0
  @State private var dragged: [ContainerColumn: CGFloat] = [:]

  static func height(rows: Int) -> CGFloat { head + CGFloat(max(rows, 2)) * row }

  var body: some View {
    let columns = ContainerColumns(width: width, showsHost: showsHost, dragged: dragged)

    VStack(spacing: 0) {
      ContainersHeader(columns: columns, dragged: $dragged)

      if scrolls {
        ScrollView { rows(columns) }.scrollEdgeFades()
      } else {
        rows(columns)
        Spacer(minLength: 0)
      }
    }
    .font(.system(size: 13))
    .lineLimit(1)
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      width = $0
    }
    .overlay {
      if items.isEmpty { Text("No matching containers.").font(.system(size: 13)).foregroundStyle(Palette.dim) }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Containers")
  }

  private func rows(_ columns: ContainerColumns) -> some View {
    let busiest = max(1, items.map(\.cpu).max() ?? 1)
    let chosen = selected.flatMap { id in items.firstIndex { $0.id == id } }

    return LazyVStack(spacing: 0) {
      ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
        let picked = index == chosen

        ContainerRow(item: item, share: item.cpu / busiest, columns: columns)
          .equatable()
          .background { if picked { highlight } }
          .overlay(alignment: .bottom) {
            if !picked, index + 1 != chosen, index + 1 != items.count {
              ContainerLine().padding(.leading, ContainerColumns.inset * 2).padding(.trailing, ContainerColumns.inset)
            }
          }
          .frame(height: Self.row)
          .contextMenu { menu(item) }
          .accessibilityAddTraits(picked ? .isSelected : [])
          .accessibilityAction { inspect(item) }
      }
    }
    .frame(height: CGFloat(items.count) * Self.row, alignment: .top)
    .background {
      PageRows(
        count: items.count, height: Self.row, selected: chosen, focus: focus,
        select: { pick(items[$0]) }, open: { inspect(items[$0]) })
    }
    .contentShape(.rect)
    .onTapGesture(count: 2) { point in if let item = item(at: point) { inspect(item) } }
    .simultaneousGesture(
      DragGesture(minimumDistance: 0).onChanged { press in
        if press.translation == .zero { click(item(at: press.location)) }
      }
    )
    .padding(.top, Self.top)
  }

  private var highlight: some View {
    RoundedRectangle(cornerRadius: 8, style: .circular)
      .fill(
        Color(
          nsColor: active && focus.held ? .selectedContentBackgroundColor : .unemphasizedSelectedContentBackgroundColor)
      )
      .padding(.horizontal, 10)
  }

  @ViewBuilder
  private func menu(_ item: ContainerItem) -> some View {
    Button("Inspect", systemImage: "info.circle") { inspect(item) }
    if showsHost { Button("Open \(item.systemName)", systemImage: "server.rack") { openHost(item.systemId) } }
    Divider()
    Button("Copy name", systemImage: "doc.on.doc") { Clipboard.copy(item.name) }
    if let image = item.image { Button("Copy image", systemImage: "doc.on.doc") { Clipboard.copy(image) } }
  }

  private func item(at point: CGPoint) -> ContainerItem? {
    let index = Int(point.y / Self.row)

    return items.indices.contains(index) ? items[index] : nil
  }

  private func click(_ item: ContainerItem?) {
    let held = NSEvent.modifierFlags

    guard let item, !held.contains(.control) else { return }

    focus.take()
    selected = held.contains(.command) && selected == item.id ? nil : item.id
  }

  private func pick(_ item: ContainerItem) {
    selected = item.id
    AccessibilityNotification.Announcement(item.name).post()
  }
}
