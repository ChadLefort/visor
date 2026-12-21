import SwiftUI
import VisorKit

struct WorkspaceView: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    Group {
      if app.signedOut {
        SignInView()
      } else if app.connecting {
        MascotLoading(caption: "Connecting to \(app.server?.origin.host() ?? "Visor")", size: 120)
      } else {
        Workspace().setupGate()
      }
    }
    .frame(minWidth: DrawerWidths.shared.leastWindow, minHeight: 600)
    .onOpenURL { app.open($0) }
    .environment(\.openURL, OpenURLAction { app.openLink($0) })
    .failureAlert()
    .changingServer()
  }
}

private struct Workspace: View {
  @Environment(AppModel.self) private var app
  @Environment(DrawerWidths.self) private var drawers
  @Bindable private var keyboard = Keyboard.shared
  @State private var settings = SettingsModel()
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    let place = app.shownTab

    NavigationSplitView(
      columnVisibility: Binding {
        keyboard.columns
      } set: {
        keyboard.show($0)
      }
    ) {
      SidebarView().toolbar(removing: .sidebarToggle)
        .navigationDrawer(drawers.navigation, folded: keyboard.sidebarShown ? nil : SidebarView.railColumn)
    } detail: {
      NavigationStack(path: path(of: place)) {
        Group {
          if let root = place.path.first { RouteScreen(route: root) } else { HomeView() }
        }
        .windowItems(app)
        .navigationDestination(for: Route.self) { route in
          RouteScreen(route: route)
            .windowItems(app)
            .pageBackdrop()
            .toolbarTitleDisplayMode(.inline)
            .navigationBarBackButtonHidden(route.isConversation && app.paths[place]?.first == route)
        }
      }
      .modifier(DeskMotion.PageArrival())
      .id("\(app.server?.origin.absoluteString ?? "") \(place.rawValue)")
      .scrollEdgeEffectStyle(.soft, for: .top)
      .overlay { NewChatComposer() }
      .paneHost { PaneArea().windowItems(app) }
      .followsHistorySwipe()
      .blursUnderModal()
    }
    // oxlint-disable-next-line visor/comments -- AppKit times the sidebar slide itself
    // AppKit times the sidebar's slide itself, about 230 ms easing in and out, whatever animation SwiftUI passes.
    .animation(still ? nil : DeskMotion.panel, value: keyboard.columns)
    .animation(still ? nil : DeskMotion.panel, value: keyboard.sidebarShown)
    .paneOverlay()
    .environment(settings)
    .windowChrome(
      sidebar: keyboard.columns != .detailOnly,
      rail: SidebarView.railColumn - SidebarView.panelInset
    )
    .receivesExtensionPicks(open: shownConversation)
    .overlay { TodoComposer() }
    .overlay { PullCommentComposer() }
    .modifier(WindowKeys(shownConversation: shownConversation))
    .modifier(PageKeys())
    .onChange(of: app.server?.origin) { keyboard.history.forget() }
    .onChange(of: History.Spot(place: place, path: app.path), initial: true) { _, spot in
      keyboard.history.saw(spot)

      if !(spot.path.last?.isConversation ?? false) { keyboard.focusing = false }
    }
    .onGeometryChange(for: Double.self) {
      $0.size.width
    } action: {
      drawers.window = $0
    }
    .talkDrawer()
    .savesSelection()
  }

  private var shownConversation: String? {
    guard case .conversation(let key)? = app.path.last else { return nil }

    return key
  }

  // oxlint-disable-next-line visor/comments -- a replaced SwiftUI NavigationStack clears its path binding on the way out
  // Each place's stack keeps its own path: switching places replaces the stack, and the one leaving clears
  // its path as it goes, which must not land on the place just opened, nor on the pane that has the keys once
  // the window is drawn as panes and this stack is the one leaving.
  private func path(of place: Place) -> Binding<[Route]> {
    Binding {
      app.paths[place] ?? []
    } set: {
      if !PaneStore.shared.chrome { app.paths[place] = $0 }
    }
  }
}

extension View {
  // oxlint-disable-next-line visor/comments -- SwiftUI toolbar item ordering for overlays
  /// SwiftUI lists a window's toolbar items outer view first, and an overlay's after the content's, so declaring them
  /// in an overlay puts them after the page's own items, Talk last.
  fileprivate func windowItems(_ app: AppModel) -> some View {
    // oxlint-disable-next-line visor/comments -- SwiftUI toolbar ordering: the system title is the toolbar's flexible room
    // Pages title themselves with a toolbar item rather than the system title, which was the toolbar's flexible
    // room; declared outside the page, this room comes before the page's own items and keeps them trailing.
    toolbar {
      if !Keyboard.shared.sidebarShown && !Keyboard.shared.focusing {
        ToolbarItem(placement: .navigation) { Color.clear.frame(width: WindowLights.span, height: 1) }
          .sharedBackgroundVisibility(.hidden)
      }

      ToolbarSpacer(.flexible)
    }
    .overlay {
      Color.clear
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .toolbar {
          if Keyboard.shared.columns == .detailOnly {
            ToolbarItem(placement: .navigation) {
              Button("Show Sidebar", systemImage: "sidebar.left") { Keyboard.shared.toggleSidebar() }
                .labelStyle(.iconOnly)
                .buttonStyle(.plain)
                .font(.system(size: 16))
                .foregroundStyle(Palette.muted)
                .frame(width: 28, height: 28)
                .contentShape(.rect)
                .help("Show Sidebar")
            }
            .sharedBackgroundVisibility(.hidden)
          }

          if app.path.last != .settings, !PaneStore.shared.chrome {
            ToolbarItem(placement: .navigation) {
              ToolbarOverview(place: app.path.last?.isConversation == true ? app.shownTab.title : nil)
            }
            .sharedBackgroundVisibility(.hidden)
          }

          if Keyboard.shared.treeHidden || app.shownTab == .code {
            ToolbarItem(placement: .primaryAction) {
              NotificationsBell().buttonStyle(ToolbarButtonStyle(iconOnly: true))
            }
            .sharedBackgroundVisibility(.hidden)
          }

          // oxlint-disable-next-line visor/comments -- AppKit toolbar inset at the window's edge
          // AppKit ends the toolbar 4 pt from the window's edge.
          ToolbarItem(placement: .primaryAction) {
            TalkButton().padding(.trailing, Space.md - ToolbarButtonStyle.itemGap)
          }
          .sharedBackgroundVisibility(.hidden)
        }
    }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI redraws every reader of the focused values with the page
/// The window's key commands, which know the conversation or page shown from the values it focuses. SwiftUI redraws
/// whatever reads those each time the page redraws, and the window's frame redrawing redraws the page in turn, so
/// the frame leaves reading them to the views that use the commands.
private struct ShownCommands: DynamicProperty {
  @Environment(AppModel.self) private var app

  var commands: KeyCommands { KeyCommands(app: app) }
}

private struct PageKeys: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var still
  private var shown = ShownCommands()

  func body(content: Content) -> some View {
    let keyboard = Keyboard.shared

    content
      .overlay {
        ZStack {
          if app.paletteOpen {
            CommandPalette(commands: shown.commands).transition(DeskMotion.palette(still: still))
          }
        }
        .animation(DeskMotion.fade, value: app.paletteOpen)
      }
      .overlay {
        if keyboard.guideOpen { KeyGuide(commands: shown.commands).transition(DeskMotion.dialog(still: still)) }
      }
      .animation(DeskMotion.fade, value: keyboard.guideOpen)
  }
}

private struct WindowKeys: ViewModifier {
  let shownConversation: String?
  private var shown = ShownCommands()

  init(shownConversation: String?) { self.shownConversation = shownConversation }

  func body(content: Content) -> some View {
    let keyboard = Keyboard.shared
    let commands = shown.commands

    content
      .overlay(alignment: .bottomTrailing) {
        if !keyboard.leading.isEmpty {
          WhichKey(commands: commands, pressed: keyboard.leading)
            .transition(.asymmetric(insertion: .opacity.animation(DeskMotion.hover.delay(0.3)), removal: .identity))
        }
      }
      .onAppear {
        KeyMonitor.shared.start()
        HistorySwipe.shared.start()
      }
      .onChange(of: KeysReach(commands, shown: shownConversation), initial: true) {
        KeyMonitor.shared.commands = commands
        HistorySwipe.shared.commands = commands
      }
  }
}

private struct KeysReach: Equatable {
  let shown: String?
  let conversation: Bool
  let pageBack: Bool?
  let pageForward: Bool?

  init(_ commands: KeyCommands, shown: String?) {
    self.shown = shown
    conversation = commands.conversationKeys != nil
    pageBack = commands.pageHistory?.canGoBack
    pageForward = commands.pageHistory?.canGoForward
  }
}

extension Route {
  fileprivate var isConversation: Bool {
    switch self {
    case .conversation, .linked: true
    default: false
    }
  }
}
