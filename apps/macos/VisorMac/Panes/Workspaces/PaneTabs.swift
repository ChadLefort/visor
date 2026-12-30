import SwiftUI
import VisorKit

struct PaneToolbarLeading: View {
  @Environment(PaneStore.self) private var store

  var body: some View {

    VStack(alignment: .leading, spacing: 2) {
      Text("Tab \(store.bar.number(of: store.bar.shownID))").font(.desk(.row, weight: .bold))
        .foregroundStyle(Palette.text)

      Text(store.countLine)
        .font(.desk(.caption))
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
  private static let switchHover = Duration.milliseconds(600)

  private static let roomPerTab = 120.0
  private static let otherChrome = 520.0

  @Environment(PaneStore.self) private var store
  @Environment(Keyboard.self) private var keyboard
  @State private var reorder = Reorder()
  @State private var plusHovered = false

  var body: some View {
    let bar = store.bar
    let hovered = store.dropTab
    let full = store.workspaces.count >= PaneLimits.shared.workspaces
    let key = keyboard.preferences.keys.labels("panes.new-tab").first
    let tip = full ? "\(PaneLimits.shared.workspaces) tabs is the most" : "New tab"
    let compact = store.area.width < Self.otherChrome + Double(bar.workspaces.count) * Self.roomPerTab

    HStack(spacing: 2) {
      HStack(spacing: 2) {
        ForEach(reorder.arranged(bar.workspaces, id: \.id)) { workspace in
          PaneTab(
            workspace: workspace, shown: workspace.id == bar.shownID,
            dropping: hovered == workspace.id && workspace.id != bar.shownID, compact: compact
          )
          .background {
            Color.clear.onGeometryChange(for: CGRect.self) {
              $0.frame(in: .global)
            } action: { frame in
              // oxlint-disable-next-line visor/comments -- a closed tab still moves as it fades out, after its frame was dropped
              if store.workspaces.contains(where: { $0.id == workspace.id }) {
                PaneDrag.shared.tabFrames[workspace.id] = frame
              }
            }
          }
          .dropDestination(for: String.self) { _, _ in PaneDrag.shared.release(onTab: workspace.id) }
          .dropConfiguration { _ in
            DropConfiguration(operation: PaneDrag.shared.lifted == nil ? .forbidden : .copy)
          }
          .onDropSessionUpdated { session in
            switch session.phase {
            case .entering, .active: PaneDrag.shared.hover(tab: workspace.id)
            default: PaneDrag.shared.leave(tab: workspace.id)
            }
          }
          .reorderItem(workspace.id, disabled: store.renamingTab != nil, shape: AnyShape(Capsule()))
        }
      }
      .reorderArea(reorder, order: bar.workspaces.map(\.id), axis: .horizontal) { store.arrange($0) }

      Button {
        _ = store.newTab()
      } label: {
        Image(systemName: "plus")
          .font(.system(size: 12, weight: .medium))
          .foregroundStyle(plusHovered && !full ? Palette.text : Palette.dim)
          .padding(.vertical, 6)
          .padding(.horizontal, 8)
          .background(Palette.text.opacity(plusHovered && !full ? 0.06 : 0), in: Capsule())
          .contentShape(Capsule())
      }
      .buttonStyle(.plain)
      .onHover { plusHovered = $0 }
      .animation(DeskMotion.hover, value: plusHovered)
      .disabled(full)
      .opacity(full ? 0.4 : 1)
      .hint(tip, keys: full ? nil : key)
    }
    .padding(3)
    .controlGlass(in: Capsule())
    .fixedSize()
    .underPaneMap()
    .onChange(of: store.workspaces.map(\.id)) { _, ids in
      let live = Set(ids)

      PaneDrag.shared.tabFrames = PaneDrag.shared.tabFrames.filter { live.contains($0.key) }
    }
    .task(id: hovered) {
      guard let target = hovered, target != store.shownID else { return }

      try? await Task.sleep(for: Self.switchHover)

      if !Task.isCancelled, PaneDrag.shared.carries, store.dropTab == target { store.show(target) }
    }
    .onDisappear {
      PaneDrag.shared.tabFrames = [:]
      store.dropTab = nil
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Tabs")
  }
}

private struct PaneTab: View {
  let workspace: PaneWorkspace
  let shown: Bool
  let dropping: Bool
  let compact: Bool
  @Environment(PaneStore.self) private var store
  @Environment(Keyboard.self) private var keyboard
  @State private var hovered = false
  @FocusState private var typing: Bool

  var body: some View {
    let alone = store.workspaces.count == 1
    let editing = store.renamingTab == workspace.id
    let active = editing && typing
    let number = store.bar.number(of: workspace.id)
    let name = store.tabName(workspace)
    let key = number < 9 ? "panes.tab-\(number)" : "panes.last-tab"
    let tip = [store.tabLabel(workspace), keyboard.preferences.keys.labels(key).first].compactMap(\.self)
      .joined(separator: " ")

    HStack(spacing: Space.xs) {
      Text("\(number)").monospacedDigit().foregroundStyle(shown ? Palette.accent : Palette.dim)

      if editing {
        PaneTabName(workspace: workspace, typing: $typing)
      } else if !compact {
        Text(name).frame(maxWidth: 160, alignment: .leading)

        if workspace.panes.count > 1 { Text("+\(workspace.panes.count - 1)").foregroundStyle(Palette.dim) }
      }
    }
    .font(.desk(.caption, weight: .medium))
    .foregroundStyle(shown || dropping ? Palette.text : hovered ? Palette.text : Palette.muted)
    .lineLimit(1)
    .padding(.vertical, active && keyboard.preferences.vim ? 3 : 6)
    .padding(.horizontal, 12)
    .background(fill, in: Capsule())
    .overlay { if dropping { Capsule().strokeBorder(Palette.accent.opacity(0.6)) } }
    .vimFieldChrome(focused: active, in: Capsule(), badge: nil)
    .contentShape(Capsule())
    .onHover { hovered = $0 }
    .onTapGesture {
      // oxlint-disable-next-line visor/comments -- a tap can end on an event that isn't the click, and NSEvent raises an exception when that is asked for its clickCount
      let click = NSApp.currentEvent.flatMap { [.leftMouseDown, .leftMouseUp].contains($0.type) ? $0 : nil }

      if click?.clickCount == 2 { store.renamingTab = workspace.id } else { store.show(workspace.id) }
    }
    .help(tip)
    .contextMenu {
      Button("Rename…") { store.renamingTab = workspace.id }

      Button("Duplicate") { store.duplicate(workspace.id) }
        .disabled(store.workspaces.count >= PaneLimits.shared.workspaces)

      Divider()

      Button("Move left") { store.moveTab(workspace.id, by: -1) }.disabled(number == 1)

      Button("Move right") { store.moveTab(workspace.id, by: 1) }.disabled(number == store.workspaces.count)

      Divider()

      Button("Close tab") { store.closeTab(workspace.id) }.disabled(alone)

      Button("Close other tabs") { store.closeOtherTabs(workspace.id) }.disabled(alone)
    }
    .animation(DeskMotion.hover, value: shown)
    .animation(DeskMotion.hover, value: hovered)
    .animation(DeskMotion.hover, value: dropping)
    .accessibilityElement(children: editing ? .contain : .combine)
    .accessibilityAddTraits(shown ? [.isButton, .isSelected] : .isButton)
    .accessibilityLabel(tip)
    .accessibilityAction { store.show(workspace.id) }
    .accessibilityAction(named: "Rename") { store.renamingTab = workspace.id }
  }

  private var fill: Color {
    if dropping { return Palette.accent.opacity(0.16) }

    if shown { return Palette.text.opacity(0.14) }

    return Palette.text.opacity(hovered ? 0.06 : 0)
  }
}

private struct PaneTabName: View {
  let workspace: PaneWorkspace
  var typing: FocusState<Bool>.Binding
  @Environment(PaneStore.self) private var store
  @State private var name = ""

  var body: some View {
    TextField("Name", text: $name)
      .textFieldStyle(.plain)
      .focused(typing)
      .background { PickerFieldFocus(active: true) { typing.wrappedValue = true } }
      .frame(minWidth: 40)
      .fixedSize()
      .onSubmit {
        store.renameTab(workspace.id, to: name)
        store.renamingTab = nil
      }
      .onExitCommand { store.renamingTab = nil }
      .onChange(of: name) { name = String(name.prefix(PaneLimits.shared.workspaceName)) }
      .onChange(of: typing.wrappedValue) {
        if !typing.wrappedValue { store.renamingTab = nil }
      }
      .onAppear {
        name = store.tabName(workspace)
        typing.wrappedValue = true
      }
  }
}
