import SwiftUI

struct TerminalSettingsView: View {
  @AppStorage(TerminalSettings.keyBar) private var order = ""

  private enum Part: Int, CaseIterable, Identifiable {
    case left, middle, right

    var id: Self { self }

    var title: String {
      switch self {
      case .left: "Pinned left"
      case .middle: "Scrolls"
      case .right: "Pinned right"
      }
    }
  }

  var body: some View {
    let layout = KeyBarLayout(saved: order)

    List {
      ForEach(Part.allCases) { part in
        let keys = Self.keys(part, in: layout)

        Section(part.title) {
          if keys.isEmpty {
            Text(part == .middle ? "Nothing scrolls" : "Nothing pinned").foregroundStyle(Palette.dim)
          }

          ForEach(keys) { item in row(item, in: part, layout: layout) }
            .onMove { from, to in
              var moved = keys

              moved.move(fromOffsets: from, toOffset: to)
              order = Self.layout(layout, with: moved, in: part).saved
            }
            .deleteDisabled(true)
        }
        .listRowBackground(Palette.panel)
      }

      Section {
        Button("Put the key bar back", role: .destructive) { order = "" }
      } footer: {
        Text(
          "Drag to sort, and move a key to another part from its menu. Panes shows only in a Rex tab with more than one pane."
        )
      }
      .listRowBackground(Palette.panel)
    }
    .environment(\.editMode, .constant(.active))
    .listScreen()
    .navigationTitle("Terminal")
    .toolbarTitleDisplayMode(.large)
  }

  private func row(_ item: KeyBarItem, in part: Part, layout: KeyBarLayout) -> some View {
    HStack(spacing: 12) {
      KeyBarGlyph(item: item)
        .font(.system(size: 13, weight: .medium))
        .foregroundStyle(Palette.text)
        .frame(width: 30, height: 30)
        .accessibilityHidden(true)
      Text(item.title)
      Spacer()

      Menu {
        ForEach(Part.allCases.filter { $0 != part }) { other in
          Button(other.title) { order = Self.move(item, to: other, in: layout).saved }
        }
      } label: {
        Text(part.title).font(.footnote).foregroundStyle(Palette.accent)
      }
      .accessibilityLabel("Move \(item.title)")
    }
  }

  private static func keys(_ part: Part, in layout: KeyBarLayout) -> [KeyBarItem] {
    switch part {
    case .left: layout.left
    case .middle: layout.middle
    case .right: layout.right
    }
  }

  private static func layout(_ layout: KeyBarLayout, with keys: [KeyBarItem], in part: Part) -> KeyBarLayout {
    var changed = layout

    switch part {
    case .left: changed.left = keys
    case .middle: changed.middle = keys
    case .right: changed.right = keys
    }

    return changed
  }

  // A key moves to the end of its new part.
  private static func move(_ item: KeyBarItem, to part: Part, in layout: KeyBarLayout) -> KeyBarLayout {
    let without = KeyBarLayout(
      left: layout.left.filter { $0 != item }, middle: layout.middle.filter { $0 != item },
      right: layout.right.filter { $0 != item })

    return Self.layout(without, with: keys(part, in: without) + [item], in: part)
  }
}
