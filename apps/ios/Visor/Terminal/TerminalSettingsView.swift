import SwiftUI

struct TerminalSettingsView: View {
  @AppStorage(TerminalSettings.keyBar) private var order = ""

  /// A key, or the heading that starts one of the bar's parts. Keys move between parts by being
  /// dragged past a heading, which itself stays put.
  private enum Row: Hashable, Identifiable {
    case part(Int)
    case key(KeyBarItem)

    var id: Self { self }
  }

  private static let parts = ["Pinned left", "Scrolls", "Pinned right"]

  var body: some View {
    let layout = KeyBarLayout(saved: order)
    let rows = [layout.left, layout.middle, layout.right].enumerated().flatMap { part, keys in
      [Row.part(part)] + keys.map(Row.key)
    }

    List {
      Section {
        ForEach(rows) { row in
          switch row {
          case .part(let part):
            Text(Self.parts[part])
              .font(.footnote.weight(.semibold))
              .foregroundStyle(Palette.muted)
              .moveDisabled(true)
          case .key(let item):
            HStack(spacing: 12) {
              badge { KeyBarGlyph(item: item) }
              Text(item.title)
            }
          }
        }
        .onMove { from, to in
          var moved = rows

          moved.move(fromOffsets: from, toOffset: to)
          order = Self.layout(moved).saved
        }
        .deleteDisabled(true)
      } header: {
        Text("Key bar")
      } footer: {
        Text(
          "Drag a key between the parts. Pinned keys stay at their end while the rest scroll. Panes shows only in a Rex tab with more than one pane."
        )
      }
      .listRowBackground(Palette.panel)

      Section {
        Button("Put the key bar back", role: .destructive) { order = "" }
      }
      .listRowBackground(Palette.panel)
    }
    .environment(\.editMode, .constant(.active))
    .listScreen()
    .navigationTitle("Terminal")
    .toolbarTitleDisplayMode(.large)
  }

  // A key dragged above the first heading still lands in the first part.
  private static func layout(_ rows: [Row]) -> KeyBarLayout {
    var parts: [[KeyBarItem]] = [[], [], []]
    var part = 0

    for row in rows {
      switch row {
      case .part(let next): part = next
      case .key(let item): parts[part].append(item)
      }
    }

    return KeyBarLayout(left: parts[0], middle: parts[1], right: parts[2])
  }

  private func badge(@ViewBuilder glyph: () -> some View) -> some View {
    glyph()
      .font(.system(size: 13, weight: .medium))
      .foregroundStyle(Palette.text)
      .frame(width: 30, height: 30)
      .keyCap(AnyShape(RoundedRectangle(cornerRadius: 8)))
      .accessibilityHidden(true)
  }
}
