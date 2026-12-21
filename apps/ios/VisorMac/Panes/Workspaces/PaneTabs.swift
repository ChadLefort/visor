import SwiftUI
import VisorKit

struct PaneToolbarLeading: View {
  var body: some View {
    let store = PaneStore.shared

    VStack(alignment: .leading, spacing: 1) {
      Text(store.shown.name).font(.system(size: 14, weight: .bold)).foregroundStyle(Palette.text)

      Text(PaneDrag.shared.item.map { "Dragging \($0.title)" } ?? store.countLine)
        .font(.system(size: 11.5))
        .foregroundStyle(Palette.dim)
    }
    .lineLimit(1)
    .fixedSize()
    .padding(.leading, Space.xs)
    .padding(.trailing, 12)
    .underPaneMap()
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }
}

struct PaneTabs: View {
  @State private var renaming: String?
  @State private var reorder = Reorder()

  var body: some View {
    let store = PaneStore.shared
    let full = store.workspaces.count >= PaneLimits.shared.workspaces
    let key = Keyboard.shared.preferences.keys.labels("panes.new-workspace").first
    let tip =
      full
      ? "\(PaneLimits.shared.workspaces) workspaces is the most"
      : ["New workspace", key].compactMap(\.self).joined(separator: " ")

    HStack(spacing: 2) {
      HStack(spacing: 2) {
        ForEach(reorder.arranged(store.workspaces, id: \.id)) { workspace in
          PaneTab(workspace: workspace, shown: workspace.id == store.shownID, renaming: $renaming)
            .reorderItem(workspace.id, disabled: renaming != nil, shape: AnyShape(Capsule()))
        }
      }
      .reorderArea(reorder, order: store.workspaces.map(\.id), axis: .horizontal) { store.arrange($0) }

      Button {
        _ = store.newWorkspace()
      } label: {
        Image(systemName: "plus")
          .font(.system(size: 12, weight: .medium))
          .foregroundStyle(Palette.dim)
          .padding(.vertical, 6)
          .padding(.horizontal, 8)
          .contentShape(Capsule())
      }
      .buttonStyle(.plain)
      .disabled(full)
      .opacity(full ? 0.4 : 1)
      .help(tip)
      .accessibilityLabel(tip)
    }
    .padding(3)
    .controlGlass(in: Capsule())
    .fixedSize()
    .underPaneMap()
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Workspaces")
  }
}

private struct PaneTab: View {
  let workspace: PaneWorkspace
  let shown: Bool
  @Binding var renaming: String?

  var body: some View {
    let store = PaneStore.shared
    let alone = store.workspaces.count == 1

    Group {
      if renaming == workspace.id {
        PaneTabName(workspace: workspace, renaming: $renaming)
      } else {
        Text(workspace.name)
      }
    }
    .font(.system(size: 12.5, weight: .medium))
    .foregroundStyle(shown ? Palette.text : Palette.muted)
    .lineLimit(1)
    .padding(.vertical, 6)
    .padding(.horizontal, 12)
    .background(Palette.text.opacity(shown ? 0.14 : 0), in: Capsule())
    .contentShape(Capsule())
    .onTapGesture(count: 2) { renaming = workspace.id }
    .onTapGesture { store.show(workspace.id) }
    .contextMenu {
      Button("Rename") { renaming = workspace.id }

      Button("Duplicate") { store.duplicate(workspace.id) }
        .disabled(store.workspaces.count >= PaneLimits.shared.workspaces)

      Divider()

      Button("Close Workspace") { store.closeWorkspace(workspace.id) }.disabled(alone)

      Button("Close Other Workspaces") { store.closeOtherWorkspaces(workspace.id) }.disabled(alone)
    }
    .animation(DeskMotion.hover, value: shown)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(shown ? [.isButton, .isSelected] : .isButton)
    .accessibilityAction { store.show(workspace.id) }
  }
}

private struct PaneTabName: View {
  let workspace: PaneWorkspace
  @Binding var renaming: String?
  @State private var name = ""
  @FocusState private var typing: Bool

  var body: some View {
    TextField("Name", text: $name)
      .textFieldStyle(.plain)
      .focused($typing)
      .frame(minWidth: 40)
      .fixedSize()
      .onSubmit {
        PaneStore.shared.rename(workspace.id, to: name)
        renaming = nil
      }
      .onExitCommand { renaming = nil }
      .onChange(of: name) { name = String(name.prefix(PaneLimits.shared.workspaceName)) }
      .onChange(of: typing) { if !typing { renaming = nil } }
      .onAppear {
        name = workspace.name
        typing = true
      }
  }
}
