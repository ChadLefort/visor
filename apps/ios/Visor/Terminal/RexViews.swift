import SwiftUI
import VisorKit

struct RexLayoutPreview: View {
  let window: RexSessions.Window
  var current: String?
  var pick: ((RexSessions.Pane) -> Void)?

  private var highlighted: String? {
    if let current, window.panes.contains(where: { $0.id == current }) { return current }

    return window.shown
  }

  var body: some View {
    let active = highlighted

    GeometryReader { geometry in
      ZStack(alignment: .topLeading) {
        ForEach(window.panes.sorted { !$0.floating && $1.floating }) { pane in
          let frame = Self.frame(pane, in: geometry.size)
          let selected = pane.id == active

          // A button rather than a tap gesture, which a navigation bar's glass swallows.
          Button {
            pick?(pane)
          } label: {
            RoundedRectangle(cornerRadius: min(4, frame.height / 4))
              .fill(selected ? Palette.accent.opacity(0.45) : Palette.panelLight)
              .overlay {
                RoundedRectangle(cornerRadius: min(4, frame.height / 4))
                  .stroke(selected ? Palette.accent : Palette.border, lineWidth: 1)
              }
              .shadow(color: .black.opacity(pane.floating ? 0.35 : 0), radius: 3)
              .contentShape(.rect)
          }
          .buttonStyle(.plain)
          .disabled(pick == nil)
          .frame(width: frame.width, height: frame.height)
          .offset(x: frame.minX, y: frame.minY)
          .accessibilityLabel(pane.label.isEmpty ? "Pane" : pane.label)
          .accessibilityRemoveTraits(pick == nil ? .isButton : [])
          .accessibilityAddTraits(selected ? .isSelected : [])
        }
      }
    }
    .aspectRatio(1.6, contentMode: .fit)
  }

  private static func frame(_ pane: RexSessions.Pane, in size: CGSize) -> CGRect {
    let rect = pane.rect.count == 4 ? pane.rect : [0, 0, 1, 1]

    return CGRect(
      x: rect[0] * size.width, y: rect[1] * size.height, width: rect[2] * size.width, height: rect[3] * size.height
    )
    .insetBy(dx: 1, dy: 1)
  }
}

struct RexTitle: View {
  let workspace: RexWorkspace

  var body: some View {
    let spot = workspace.current
    let split = (spot?.window.panes.count ?? 0) > 1

    HStack(spacing: 8) {
      Button {
        workspace.switching = true
      } label: {
        VStack(spacing: 1) {
          HStack(spacing: 5) {
            Text(heading).font(.subheadline.weight(.semibold)).lineLimit(1)

            Image(systemName: "chevron.down").font(.caption2.weight(.bold)).foregroundStyle(Palette.muted)
          }

          if let spot, split {
            Text("\(spot.window.name(spot.tabNumber ?? 1)) · pane \(spot.index + 1) of \(spot.window.panes.count)")
              .font(.caption2)
              .foregroundStyle(Palette.dim)
              .lineLimit(1)
          }
        }
        .foregroundStyle(Palette.text)
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .contentShape(.capsule)
      }
      .buttonStyle(.plain)
      .accessibilityLabel(
        split
          ? "Rex: \(workspace.title), pane \((spot?.index ?? 0) + 1) of \(spot?.window.panes.count ?? 0)"
          : "Rex: \(workspace.title)"
      )
      .accessibilityHint("Shows every pane to switch to")

      if let spot, split {
        RexLayoutPreview(window: spot.window, current: workspace.block) { pane in
          workspace.show(session: spot.session.id, block: pane.id)
        }
        .frame(width: 34)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Panes")
      }
    }
    // The bar gives its title the whole width, under its buttons too, so it keeps to the middle.
    .frame(maxWidth: 240)
    .sensoryFeedback(.selection, trigger: workspace.block)
  }

  private var heading: String {
    guard let spot = workspace.current else { return "Rex" }

    return spot.pane.label.isEmpty ? spot.window.name(spot.tabNumber ?? 1) : spot.pane.label
  }
}

struct RexTiles: View {
  let workspace: RexWorkspace

  private struct Tile: Identifiable {
    let action: RexAction
    let title: String
    let symbol: String
    var destructive = false
    var popup = false

    var id: String { action.keyName }
  }

  private var tiles: [Tile] {
    RexCommand.allCases.map { command in
      Tile(action: .command(command), title: command.title, symbol: command.symbol, destructive: command.destructive)
    }
      + (workspace.rex?.popups ?? []).map { name in
        Tile(action: .popup(name), title: name, symbol: Self.popupSymbol(name), popup: true)
      }
  }

  var body: some View {
    PanelGrid(items: tiles) { tile($0) }
    if let spot = workspace.current, spot.session.windows.count > 1 {
      RexTabRow(
        windows: Array(spot.session.windows.prefix(9)), session: spot.session, workspace: workspace,
        current: spot.tabNumber
      ) {
        workspace.run(.goToTab($0))
      }
    }
  }

  private func tile(_ tile: Tile) -> some View {
    let keys = workspace.keys(tile.action)
    let acting = workspace.acting == tile.action && !tile.popup

    return Button {
      workspace.run(tile.action)
    } label: {
      PanelTile(
        title: tile.title,
        keys: keys,
        tint: tile.destructive ? Palette.red : Palette.text,
        leading: AnyView(
          Group {
            if acting {
              ProgressView().controlSize(.small)
            } else {
              Image(systemName: tile.symbol).font(.system(size: 14, weight: .semibold))
                .foregroundStyle(tile.destructive ? Palette.red : Palette.accent)
            }
          })
      )
    }
    .buttonStyle(.plain)
    .disabled(workspace.acting != nil)
    .accessibilityLabel(tile.title)
    .accessibilityHint(keys.map { "Rex key \($0)" } ?? "")
  }

  private static func popupSymbol(_ name: String) -> String {
    if let symbol = RexProgramMark.symbol(for: name) { return symbol }

    return name == "usage" ? "chart.bar" : "macwindow"
  }
}

/// The session's tabs, sharing the row: each shows its program's mark and its name, then just the mark
/// and number, then the number, as more tabs open.
private struct RexTabRow: View {
  let windows: [RexSessions.Window]
  let session: RexSessions.Session
  let workspace: RexWorkspace
  let current: Int?
  let go: (Int) -> Void
  @State private var width: CGFloat = 0

  private static let gap: CGFloat = 6

  var body: some View {
    let count = CGFloat(max(windows.count, 1))
    let share = (width - Self.gap * (count - 1)) / count

    SharedRow(spacing: Self.gap) {
      ForEach(Array(windows.enumerated()), id: \.element.id) { index, window in
        tab(window, number: index + 1, share: share)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      width = $0
    }
  }

  private func tab(_ window: RexSessions.Window, number: Int, share: CGFloat) -> some View {
    let named = share >= 84
    let marked = share >= 56
    let shown = window.panes.first { $0.id == window.shown }

    return Button {
      go(number)
    } label: {
      HStack(spacing: 6) {
        if marked { RexProgramMark(program: shown?.program, size: 14) }

        Text(named ? window.name(number) : "\(number)")
          .font(named ? .subheadline.weight(.medium) : .mono(15, weight: .medium))
          .lineLimit(1)
      }
      .foregroundStyle(number == current ? Palette.accent : Palette.text)
      .padding(.horizontal, marked ? 12 : 0)
      .frame(minWidth: 0, idealWidth: marked ? nil : 40, maxWidth: marked ? nil : 40, minHeight: 36)
      .keyCap(.rect(cornerRadius: 9), on: number == current)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .contentShape(.contextMenuPreview, .rect(cornerRadius: 9))
    .rexWindowMenu(window, in: session, workspace: workspace)
    .accessibilityLabel("Tab \(number), \(window.name(number))")
    .accessibilityAddTraits(number == current ? .isSelected : [])
  }
}

/// A row that gives each view its natural width while they all fit, and otherwise caps the widest at
/// an even share of what the narrower ones leave, so only long names are cut short.
private struct SharedRow: Layout {
  var spacing: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let sizes = subviews.map { $0.sizeThatFits(.unspecified) }
    let natural = sizes.map(\.width).reduce(0, +) + spacing * CGFloat(max(subviews.count - 1, 0))

    return CGSize(width: min(proposal.width ?? natural, natural), height: sizes.map(\.height).max() ?? 0)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let widths = subviews.map { $0.sizeThatFits(.unspecified).width }
    let cap = Self.cap(widths, room: bounds.width - spacing * CGFloat(max(subviews.count - 1, 0)))
    var x = bounds.minX

    for (subview, width) in zip(subviews, widths) {
      let placed = min(width, cap)

      subview.place(
        at: CGPoint(x: x, y: bounds.midY), anchor: .leading,
        proposal: ProposedViewSize(width: placed, height: bounds.height))
      x += placed + spacing
    }
  }

  /// The widest any view may be so all fit in `room`: the narrow ones keep their width, and the rest
  /// split what's left evenly.
  static func cap(_ widths: [CGFloat], room: CGFloat) -> CGFloat {
    var left = room

    for (index, width) in widths.sorted().enumerated() {
      let share = left / CGFloat(widths.count - index)

      if width > share { return share }

      left -= width
    }

    return .infinity
  }
}
