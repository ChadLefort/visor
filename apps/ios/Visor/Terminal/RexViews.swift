import SwiftUI
import VisorKit

struct RexLayoutPreview: View {
  let window: RexSessions.Window
  var current: String?
  var pick: ((RexSessions.Pane) -> Void)?

  var body: some View {
    GeometryReader { geometry in
      ZStack(alignment: .topLeading) {
        ForEach(window.panes.sorted { !$0.floating && $1.floating }) { pane in
          let frame = Self.frame(pane, in: geometry.size)

          // A button rather than a tap gesture, which a navigation bar's glass swallows.
          Button {
            pick?(pane)
          } label: {
            RoundedRectangle(cornerRadius: min(4, frame.height / 4))
              .fill(pane.id == current ? Palette.accent.opacity(0.45) : Palette.panelLight)
              .overlay {
                RoundedRectangle(cornerRadius: min(4, frame.height / 4))
                  .stroke(pane.id == window.focused ? Palette.accent : Palette.border, lineWidth: 1)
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
          .accessibilityAddTraits(pane.id == current ? .isSelected : [])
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
      if let spot, split {
        RexLayoutPreview(window: spot.window, current: workspace.block) { pane in
          workspace.show(session: spot.session.id, block: pane.id)
        }
        .frame(width: 34)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Panes")
      }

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
      RexTabRow(windows: Array(spot.session.windows.prefix(9)), current: spot.tabNumber) {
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

private struct RexTabRow: View {
  let windows: [RexSessions.Window]
  let current: Int?
  let go: (Int) -> Void

  private enum Detail { case named, marked, numbered }

  var body: some View {
    ViewThatFits(in: .horizontal) {
      row(.named)
      row(.marked)
      row(.numbered)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func row(_ detail: Detail) -> some View {
    HStack(spacing: 6) {
      ForEach(Array(windows.enumerated()), id: \.element.id) { index, window in
        let number = index + 1
        let shown = window.panes.first { $0.id == window.shown }

        Button {
          go(number)
        } label: {
          HStack(spacing: 6) {
            if detail != .numbered { RexProgramMark(program: shown?.program, size: 14) }

            Text(detail == .named ? window.name(number) : "\(number)")
              .font(detail == .named ? .subheadline.weight(.medium) : .mono(15, weight: .medium))
              .lineLimit(1)
              .fixedSize()
          }
          .foregroundStyle(number == current ? Palette.accent : Palette.text)
          .padding(.horizontal, 12)
          .frame(minWidth: 40, minHeight: 36)
          .keyCap(.rect(cornerRadius: 9), on: number == current)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Tab \(number), \(window.name(number))")
        .accessibilityAddTraits(number == current ? .isSelected : [])
      }
    }
    .fixedSize(horizontal: true, vertical: false)
  }
}
