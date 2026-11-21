import SwiftUI
import VisorKit

/// Snippets by group as a grid over the foot of the screen, with a number row, adding and editing.
struct TerminalSnippetsPanel: View {
  @Environment(AppModel.self) private var app
  let session: TerminalSession
  let keyboard: TerminalKeyboard
  /// A Rex terminal's workspace, which adds the Rex group.
  var rex: RexWorkspace?
  @State private var snippets = TerminalSnippets.shared
  @AppStorage("terminalSnippetGroup") private var group: TerminalSnippet.Group = .shell
  @State private var adding: TerminalSnippet.Group?

  var body: some View {
    VStack(spacing: 12) {
      HStack(spacing: 6) {
        // The groups by name, as a switch, rather than icons.
        HStack(spacing: 2) {
          ForEach(groups) { item in
            Button(item.title) { group = item }
              .font(.subheadline.weight(.semibold))
              .foregroundStyle(shown == item ? Palette.text : Palette.muted)
              .padding(.horizontal, 12)
              .frame(height: 32)
              .background(shown == item ? Palette.panelLight : .clear, in: .capsule)
          }
        }
        .padding(3)
        .background(Palette.bg.opacity(0.5), in: .capsule)

        Spacer()

        HStack(spacing: 4) {
          if shown != .rex {
            Button("Add a snippet", systemImage: "plus") { adding = group }.frame(width: 36, height: 36)
            Button("Edit snippets", systemImage: "pencil") { keyboard.editingSnippets = true }
              .frame(width: 36, height: 36)
          }
          Button("Close", systemImage: "xmark") { keyboard.panelOpen = false }
            .labelStyle(.iconOnly)
            .frame(width: 36, height: 36)
            .background(Palette.panelLight.opacity(0.7), in: .circle)
        }
        .labelStyle(.iconOnly)
        .font(.system(size: 15, weight: .medium))
        .contentShape(.rect)
      }
      .foregroundStyle(Palette.text)
      .buttonStyle(.plain)
      .padding(.horizontal, 2)

      if shown == .agents { AgentTiles(session: session, keyboard: keyboard, rex: rex) }

      if shown == .rex, let rex {
        RexTiles(workspace: rex)
      } else {
        PanelGrid(items: snippets.members(of: shown)) { tile($0) }
      }

      ScrollView(.horizontal, showsIndicators: false) {
        HStack(spacing: 8) {
          ForEach(1...9, id: \.self) { number in
            // In Rex's group the numbers go to a tab, as the owner's prefix and a number do.
            Button("\(number)") {
              if shown == .rex, let rex {
                rex.run(RexAction(.goToTab, index: number))
              } else {
                session.send(Array("\(number)".utf8))
              }
            }
            .accessibilityLabel(shown == .rex ? "Tab \(number)" : "\(number)")
            .font(.mono(17, weight: .medium))
            .foregroundStyle(Palette.text)
            .frame(width: 46, height: 44)
            .background(Palette.panelLight.opacity(0.7), in: .rect(cornerRadius: 12))
            .buttonStyle(.plain)
          }
        }
      }
    }
    .padding(14)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 30))
    .padding(.horizontal, 8)
    .sheet(item: $adding) { group in SnippetsSheet(adding: group) }
    .task { await TerminalAgents.shared.load(app) }
  }

  /// The group on show: Rex's only in a Rex terminal.
  private var shown: TerminalSnippet.Group { group == .rex && rex == nil ? .shell : group }

  private var groups: [TerminalSnippet.Group] {
    rex == nil ? TerminalSnippet.Group.editable : TerminalSnippet.Group.allCases
  }

  private func tile(_ snippet: TerminalSnippet) -> some View {
    Button {
      session.run(snippet)
    } label: {
      PanelTile(title: snippet.name, keys: snippet.shown)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(snippet.name)
    .accessibilityHint(snippet.shown)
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

  static let height: CGFloat = 44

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
          .minimumScaleFactor(0.7)
          .padding(.horizontal, 6)
          .padding(.vertical, 3)
          .background(Palette.bg.opacity(0.6), in: .rect(cornerRadius: 6))
          .overlay(RoundedRectangle(cornerRadius: 6).stroke(Palette.border, lineWidth: 1))
      }
    }
    .padding(.horizontal, 10)
    .frame(maxWidth: .infinity, minHeight: Self.height, alignment: .leading)
    .background(Palette.panelLight.opacity(0.55), in: .rect(cornerRadius: 12))
    .contentShape(.rect)
  }
}
