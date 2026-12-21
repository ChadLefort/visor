import SwiftUI
import VisorKit

struct KeyGuide: View {
  let commands: KeyCommands
  @Environment(PaneStore.self) private var paneStore
  @Environment(VimFocus.self) private var vimFocus
  @State private var width: CGFloat = 0
  @State private var contentHeight: CGFloat = 0
  @FocusState private var focused: Bool

  private static let columnWidth: CGFloat = 320

  var body: some View {
    ZStack {
      ModalScrim(label: "Close the key guide") { close() }

      VStack(spacing: 0) {
        header

        Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)

        ScrollView {
          columns
            .padding(Space.xxl)
            .onGeometryChange(for: CGFloat.self) {
              $0.size.height
            } action: {
              contentHeight = $0
            }
        }
        .frame(maxHeight: contentHeight)
        .scrollEdgeFades()
        .onGeometryChange(for: CGFloat.self) {
          $0.size.width
        } action: {
          width = $0
        }
      }
      .frame(maxWidth: 1200)
      .background(Palette.panel, in: .rect(cornerRadius: Space.cardRadius))
      .background(Palette.bg, in: .rect(cornerRadius: Space.cardRadius))
      .overlay { RoundedRectangle(cornerRadius: Space.cardRadius).strokeBorder(Palette.text.opacity(0.1)) }
      .padding(.horizontal, Space.pageMargin)
      .padding(.vertical, Space.xxxl)
    }
    .focusable()
    .focusEffectDisabled()
    .focused($focused)
    .onAppear { focused = true }
    .onKeyPress(.escape) {
      close()

      return .handled
    }
  }

  private var header: some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.md) {
      Text("Keys").font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.text)

      Text(commands.keyboard.preferences.vim ? "Vim keys are on" : "Vim keys are off: turn them on in the View menu")
        .font(.system(size: 13))
        .foregroundStyle(Palette.muted)

      Spacer()

      Button("Done") { close() }.buttonStyle(BoardButtonStyle(prominent: true)).keyboardShortcut(.cancelAction)
    }
    .padding(.horizontal, Space.xxl)
    .padding(.vertical, Space.md)
  }

  private var columns: some View {
    let count = max(1, Int((width - Space.xxl * 2 + Space.xxl) / (Self.columnWidth + Space.xxl)))
    var stacks = Array(repeating: [Section](), count: count)
    var heights = Array(repeating: 0, count: count)

    for group in groups {
      let shortest = heights.indices.min { heights[$0] < heights[$1] } ?? 0

      stacks[shortest].append(group)
      heights[shortest] += group.rows.count + 2
    }

    return HStack(alignment: .top, spacing: Space.xxl) {
      ForEach(stacks.indices, id: \.self) { index in
        VStack(alignment: .leading, spacing: Space.xxl) {
          ForEach(stacks[index], id: \.id) { group in section(group) }
        }
        .frame(maxWidth: .infinity, alignment: .top)
      }
    }
  }

  private func section(_ group: Section) -> some View {
    VStack(alignment: .leading, spacing: Space.headingGap) {
      Text(group.label).sectionLabel().padding(.horizontal, Space.xxs)

      VStack(spacing: 0) {
        ForEach(group.rows, id: \.id) { row in
          HStack(spacing: Space.md) {
            Text(row.label).font(.system(size: 13)).foregroundStyle(Palette.text)

            Spacer(minLength: Space.sm)

            HStack(spacing: Space.xxs) { ForEach(row.keys, id: \.self) { KeyCap(text: $0) } }
          }
          .padding(.horizontal, Space.rowX)
          .frame(minHeight: 36)

          if row.id != group.rows.last?.id {
            Rectangle().fill(Palette.text.opacity(0.05)).frame(height: 1).padding(.leading, Space.rowX)
          }
        }
      }
      .deskPanel()
    }
  }

  private func close() {
    commands.keyboard.guideOpen = false

    let store = paneStore
    let focus = vimFocus

    if store.chrome {
      DispatchQueue.main.async {
        store.canvas?.giveKeys(to: store.shown.focused)
        PaneFocus.focusPaneTable(store.shown.focused, in: store.canvas?.window)
        focus.syncResponder(in: store.canvas?.window)
      }
    }
  }

  private struct Row {
    let id: String
    let label: String
    let keys: [String]
  }

  private struct Section {
    let id: String
    let label: String
    let rows: [Row]
  }

  private var groups: [Section] {
    let taken = KeyMap.actions.filter { commands.command($0.id)?.enabled == true }.map { commands.labels($0.id) }
    var sections: [Section] = []

    for group in KeyMap.groups {
      let ordered = KeyMap.actions.filter { $0.group == group.id }
      let actions =
        group.id == "panes"
        ? ordered.filter { $0.id == "panes.map" } + ordered.filter { $0.id != "panes.map" }
        : ordered
      let rows =
        actions
        .compactMap { action -> Row? in
          guard let command = commands.command(action.id) else { return nil }

          let keys = commands.labels(action.id)

          return keys.isEmpty || !command.enabled && taken.contains(keys)
            ? nil : Row(id: action.id, label: action.label, keys: keys)
        }

      if !rows.isEmpty { sections.append(Section(id: group.id, label: group.label, rows: rows)) }

      if group.id == "panes" {
        let modeRows = PaneKeyLegend.entries(commands.keyboard.preferences.keys).map { entry in
          Row(id: "pane-mode.\(entry.label)", label: entry.label, keys: [entry.keys])
        }

        sections.append(Section(id: "pane-mode", label: "Pane mode", rows: modeRows))
      }
    }

    return sections
  }
}
