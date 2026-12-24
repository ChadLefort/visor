import SwiftUI
import VisorKit

extension View {
  func paneHost(@ViewBuilder panes: () -> some View) -> some View {
    modifier(PaneHost(panes: panes()))
  }

  // oxlint-disable-next-line visor/comments -- NavigationSplitView owns navigation for every stack inside its columns
  /// The panes, drawn over the split view. A split view owns navigation for every stack inside its columns, so a
  /// pane's own stack in the detail column never shows the page pushed on it; over the split view it does.
  func paneOverlay() -> some View {
    overlay { PaneLayer() }
  }
}

private struct PaneHost<Panes: View>: ViewModifier {
  let panes: Panes
  @Environment(PaneStore.self) private var store
  @State private var hosted = false

  func body(content: Content) -> some View {
    let asPanes = store.chrome || hosted

    Group {
      if asPanes {
        NavigationStack { panes }
      } else {
        content
      }
    }
    .id(asPanes)
    // oxlint-disable-next-line visor/comments -- NavigationSplitView pops the detail stack when sidebar selection changes on the same pass
    // Let the sidebar selection settle to the remaining pane before mounting the one-pane detail stack, or
    // NavigationSplitView's selection sync pops its pushed route back to root.
    .onChange(of: store.chrome, initial: true) { _, now in
      if now {
        hosted = true
      } else {
        Task { @MainActor in
          if !store.chrome { hosted = false }
        }
      }
    }
    // oxlint-disable-next-line visor/comments -- SwiftUI pops the detail stack when its own geometry is observed
    // Measured from a background: with onGeometryChange on the stack itself, the split view pops a route pushed
    // along with a change of the sidebar's selection, such as a conversation opened at launch.
    .background {
      Color.clear.onGeometryChange(for: CGRect.self) {
        $0.frame(in: .global)
      } action: { area in
        store.area = area

        if !store.chrome { store.bounds = PaneArea.room(in: area.size) }
      }
    }
    .savesPanes()
    .answersPaneCommands()
    .recordsPaneRecents()
    .panesAtLaunch()
  }
}

struct PaneArea: View {
  static func room(in size: CGSize) -> CGRect {
    CGRect(x: 0, y: 0, width: max(0, size.width - PaneFrames.gap), height: max(0, size.height - PaneFrames.gap))
  }

  var body: some View {
    Color.clear
      .toolbar(removing: .title)
      .toolbar {
        ToolbarItem(placement: .navigation) {
          HStack(spacing: 0) {
            PaneToolbarLeading()
            PaneTabs()
          }
          .windowLightsClearance()
        }
        .sharedBackgroundVisibility(.hidden)

        ToolbarItem(placement: .primaryAction) { PaneLayoutChip() }.sharedBackgroundVisibility(.hidden)
      }
      .modifier(PaneWindowTitle())
  }
}

/// Follows the shown tab's name, which follows the focus, without declaring the toolbar again.
private struct PaneWindowTitle: ViewModifier {
  @Environment(PaneStore.self) private var store

  func body(content: Content) -> some View { content.navigationTitle(store.tabLabel(store.shown)) }
}

private struct PaneLayer: View {
  @Environment(AppModel.self) private var app
  @Environment(SettingsModel.self) private var settings
  @Environment(PaneStore.self) private var store
  @Environment(\.rerunSetup) private var rerunSetup

  var body: some View {
    let environment = PaneEnvironment(app: app, settings: settings, rerunSetup: rerunSetup)

    PaneWindowsAnchor(environment: environment)
      .frame(width: 0, height: 0)
      .allowsHitTesting(false)
      .accessibilityHidden(true)

    GeometryReader { proxy in
      let origin = proxy.frame(in: .global).origin
      let area = store.area.offsetBy(dx: -origin.x, dy: -origin.y)

      if store.chrome, !store.area.isEmpty {
        let room = PaneArea.room(in: area.size)

        PaneCanvas(workspace: store.shown, models: store.models, environment: environment)
          .frame(width: room.width, height: room.height)
          .offset(x: area.minX, y: area.minY)
          .blursUnderModal()
      }

      // oxlint-disable-next-line visor/comments -- a navigation stack puts a pushed page above its own overlay
      // Out here rather than over the detail's stack, which draws a page pushed on it above an overlay of its own.
      NewChatComposer()
        .mounted(at: .overlays)
        .frame(width: area.width, height: area.height)
        .offset(x: area.minX, y: area.minY)
    }

    PaneZones()
    PaneChipLayer()
    PaneMapLayer()
  }
}
