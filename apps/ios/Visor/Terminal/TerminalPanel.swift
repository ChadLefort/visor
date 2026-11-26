import SwiftUI
import VisorKit

struct TerminalSnippetsPanel: View {
  @Environment(AppModel.self) private var app
  let host: TerminalHost
  @State private var snippets = TerminalSnippets.shared
  @AppStorage(TerminalSettings.panelTab) private var tab: TerminalPanelTab = .shell
  @State private var adding: TerminalSnippet.Group?

  var body: some View {
    VStack(spacing: 12) {
      HStack(spacing: 6) {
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

struct NumberRow: View {
  let press: (Int) -> Void

  var body: some View {
    HStack(spacing: 6) {
      ForEach(1...9, id: \.self) { number in
        Button("\(number)") { press(number) }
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

struct PanelTile: View {
  let title: String
  var keys: String?
  var tint = Palette.text
  var leading: AnyView?

  static let height: CGFloat = 50

  // The keys sit under the title, so a long shortcut never squeezes the name out.
  var body: some View {
    HStack(spacing: 8) {
      if let leading { leading.frame(width: 20) }

      VStack(alignment: .leading, spacing: 1) {
        Text(title).font(.subheadline.weight(.medium)).foregroundStyle(tint).lineLimit(1).minimumScaleFactor(0.75)

        if let keys, !keys.isEmpty {
          Text(keys).font(.mono(11, weight: .medium)).foregroundStyle(Palette.dim).lineLimit(1).minimumScaleFactor(0.8)
        }
      }

      Spacer(minLength: 0)
    }
    .padding(.vertical, 6)
    .padding(.horizontal, 10)
    .frame(maxWidth: .infinity, minHeight: Self.height, alignment: .leading)
    .keyCap(.rect(cornerRadius: 12))
    .contentShape(.rect)
  }
}

extension View {
  /// A filled key without an outline, tinted while it's on, as the key bar's keys are.
  func keyCap(_ shape: some Shape, on: Bool = false) -> some View {
    // A wash of the text's own colour, so it stands off the panel in a light theme as in a dark one.
    background(on ? Palette.accentSoft : Palette.text.opacity(0.09), in: shape)
  }
}
