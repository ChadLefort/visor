import SwiftUI
import VisorKit

/// Snippets by group as a grid over the foot of the screen, with a number row, adding and editing.
struct TerminalSnippetsPanel: View {
  @Environment(AppModel.self) private var app
  let host: TerminalHost
  @State private var snippets = TerminalSnippets.shared
  @AppStorage(TerminalSettings.panelTab) private var tab: TerminalPanelTab = .shell
  @State private var adding: TerminalSnippet.Group?

  var body: some View {
    VStack(spacing: 12) {
      HStack(spacing: 6) {
        // The groups by name, as a switch, rather than icons.
        HStack(spacing: 2) {
          ForEach(host.panelTabs) { item in
            Button(item.title) { tab = item }
              .font(.subheadline.weight(.semibold))
              .foregroundStyle(shown == item ? Palette.text : Palette.muted)
              .padding(.horizontal, 12)
              .frame(height: 28)
              .background(shown == item ? Palette.panelLight : .clear, in: .capsule)
          }
        }
        .padding(3)
        .background(Palette.bg.opacity(0.5), in: .capsule)

        Spacer()

        HStack(spacing: 4) {
          if let group = shown.group {
            Button("Add a snippet", systemImage: "plus") { adding = group }.frame(width: 32, height: 32)
            Button("Edit snippets", systemImage: "pencil") { host.keyboard.editingSnippets = true }
              .frame(width: 32, height: 32)
          }
          Button("Close", systemImage: "xmark") { host.keyboard.panelOpen = false }
            .labelStyle(.iconOnly)
            .frame(width: 32, height: 32)
            .background(Palette.panelLight.opacity(0.7), in: .circle)
        }
        .labelStyle(.iconOnly)
        .font(.system(size: 14, weight: .medium))
        .contentShape(.rect)
      }
      .foregroundStyle(Palette.text)
      .buttonStyle(.plain)
      .padding(.horizontal, 2)

      if shown == .agents {
        AgentTiles(here: host.agentHere) { agent, place in
          host.keyboard.panelOpen = false
          host.startAgent(agent, in: place, app)
        }
      }

      if let group = shown.group {
        PanelGrid(items: snippets.members(of: group)) { tile($0) }
        NumberRow { host.session.send(Array("\($0)".utf8)) }
      } else if case .rex(let workspace) = host.place {
        RexTiles(workspace: workspace)
      }
    }
    .padding(14)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 30))
    .padding(.horizontal, 8)
    .sheet(item: $adding) { group in SnippetsSheet(adding: group) }
    .task { await TerminalAgents.shared.load(app) }
  }

  private var shown: TerminalPanelTab { host.panelTabs.contains(tab) ? tab : .shell }

  private func tile(_ snippet: TerminalSnippet) -> some View {
    Button {
      host.session.run(snippet)
    } label: {
      PanelTile(title: snippet.name, keys: snippet.shown)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(snippet.name)
    .accessibilityHint(snippet.shown)
  }
}

/// The panel's numbers, 1 to 9, sharing the row's width.
struct NumberRow: View {
  var label: (Int) -> String = { "\($0)" }
  let press: (Int) -> Void

  var body: some View {
    HStack(spacing: 6) {
      ForEach(1...9, id: \.self) { number in
        Button("\(number)") { press(number) }
          .accessibilityLabel(label(number))
          .font(.mono(15, weight: .medium))
          .foregroundStyle(Palette.text)
          .frame(maxWidth: .infinity, minHeight: 34)
          .keyCap(.rect(cornerRadius: 9))
          .contentShape(.rect)
          .buttonStyle(.plain)
      }
    }
  }
}

/// The panel's tiles two to a row. Up to four rows sit as they are; more scroll in four rows' room.
struct PanelGrid<Item: Identifiable, Cell: View>: View {
  let items: [Item]
  @ViewBuilder let cell: (Item) -> Cell

  private static var visibleRows: Int { 4 }

  var body: some View {
    if (items.count + 1) / 2 > Self.visibleRows {
      ScrollView { grid }.frame(height: CGFloat(Self.visibleRows) * (PanelTile.height + 8) - 8)
    } else {
      grid
    }
  }

  private var grid: some View {
    Grid(horizontalSpacing: 8, verticalSpacing: 8) {
      ForEach(Array(stride(from: 0, to: items.count, by: 2)), id: \.self) { start in
        GridRow {
          ForEach(items[start..<min(start + 2, items.count)]) { cell($0) }

          if start + 1 >= items.count { Color.clear.frame(height: 1) }
        }
      }
    }
  }
}

/// One of the panel's actions as a row: a mark, what it does, and the keys it sends, as a key cap.
struct PanelTile: View {
  let title: String
  var keys: String?
  var tint = Palette.text
  var leading: AnyView?

  static let height: CGFloat = 38

  var body: some View {
    HStack(spacing: 8) {
      if let leading { leading.frame(width: 20) }

      Text(title).font(.subheadline.weight(.medium)).foregroundStyle(tint).lineLimit(1).minimumScaleFactor(0.75)

      Spacer(minLength: 4)

      if let keys, !keys.isEmpty {
        Text(keys)
          .font(.mono(12, weight: .semibold))
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
          .fixedSize()
          .padding(.horizontal, 6)
          .padding(.vertical, 3)
          .background(Palette.bg.opacity(0.6), in: .rect(cornerRadius: 6))
          .overlay(RoundedRectangle(cornerRadius: 6).stroke(Palette.border, lineWidth: 1))
      }
    }
    .padding(.horizontal, 10)
    .frame(maxWidth: .infinity, minHeight: Self.height, alignment: .leading)
    // Solid, with an edge, so each tile stands out on the panel's glass.
    .keyCap(.rect(cornerRadius: 12))
    .contentShape(.rect)
  }
}

extension View {
  /// The terminal's key look: solid, with an edge, and lit in the accent while it's on.
  func keyCap(_ shape: some InsettableShape, on: Bool = false) -> some View {
    background(on ? Palette.accentSoft : Palette.panelLight, in: shape)
      .overlay(shape.stroke(on ? Palette.accent.opacity(0.5) : Palette.border, lineWidth: 1))
  }
}
