import SwiftUI
import VisorKit

struct WorkspaceView: View {
  @Environment(AppModel.self) private var app
  @Environment(DrawerWidths.self) private var drawers
  // oxlint-disable-next-line visor/comments -- a window's first frame waits until SwiftUI has built everything its first update holds
  /// The window goes on screen empty first, and the workspace, which takes a few hundred milliseconds to build, fills
  /// it straight after.
  @State private var windowShown = false

  private var showingSignIn: Bool { app.signedOut }

  var body: some View {
    Group {
      if showingSignIn {
        SignInView().background { SheetKeys().id(app.pendingTwoFactor == nil) }
      } else if let problem = app.localBackend.failure {
        LocalBackendErrorView(failure: problem)
      } else if app.localBackend.stopped {
        LocalBackendStoppedView()
      } else if !windowShown {
        Color.clear.afterFirstFrame { windowShown = true }
      } else if app.loadingWorkspace {
        MascotLoading(
          caption: app.localBackend.starting
            ? "Starting Visor"
            : "Connecting to \(app.server?.origin.host() ?? "Visor")",
          size: 120)
      } else {
        Workspace().setupGate().stagesLaunch()
      }
    }
    .frame(minWidth: drawers.leastWindow, minHeight: 600)
    .timesStartup(content: windowShown && !app.loadingWorkspace)
    .onOpenURL { app.open($0) }
    .environment(\.openURL, OpenURLAction { app.openLink($0) })
    .failureAlert()
    .changingServer()
    .confirmationDialog(
      LocalBackendLifecycle.stopConfirmationTitle(runningCount: app.runningChatCount),
      isPresented: Binding {
        app.localBackend.confirmingStop
      } set: {
        app.localBackend.confirmingStop = $0
      },
      titleVisibility: .visible
    ) {
      Button("Stop backend", role: .destructive) { app.stopLocalBackend() }
      Button("Cancel", role: .cancel) {}
    } message: {
      Text(LocalBackendLifecycle.stopConfirmationMessage)
    }
  }
}

extension AppModel {
  var loadingWorkspace: Bool {
    (localBackend.starting || connecting) && dashboard == nil
  }
}

private struct Workspace: View {
  @Environment(AppModel.self) private var app
  @Environment(DrawerWidths.self) private var drawers
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var paneStore
  @Environment(VimFocus.self) private var vimFocus
  @Environment(\.desktopLayout) private var desktopLayout
  @State private var settings = SettingsModel()
  // oxlint-disable-next-line visor/comments -- SwiftUI builds a page's whole view graph again each time it's shown anew
  /// The places shown last, newest last, whose pages stay built behind the shown one, so going back to one is instant.
  @State private var kept: [Place] = []
  @State private var frozen: [Place: CGSize] = [:]
  @State private var room = PlaceRoom()
  @State private var narrow = false
  @State private var roomy = false
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    #if DEBUG
      let _ = HitchMeter.body("Workspace")
    #endif
    let docked = paneStore.docked.navigation
    let place = docked.shown(among: app.tabs)
    let stack = docked.paths[place] ?? []
    let paneChrome = paneStore.chrome

    NavigationSplitView(
      columnVisibility: Binding {
        keyboard.columns
      } set: {
        keyboard.show($0)
      }
    ) {
      Color.clear
        .toolbar(removing: .sidebarToggle)
        .navigationDrawer()
    } detail: {
      NavigationStack(path: path(of: place, in: docked)) {
        ZStack(alignment: .topLeading) {
          ForEach(kept.contains(place) ? kept : kept + [place], id: \.self) { root in
            let top = root == place && stack.isEmpty && !paneChrome

            Group {
              if let first = root.path.first { RouteScreen(route: first) } else { HomeView() }
            }
            .modifier(DeskMotion.PageArrival())
            .opacity(top ? 1 : 0)
            .allowsHitTesting(top)
            .accessibilityHidden(!top)
            .environment(\.vimCovered, !top)
            .environment(\.placeBehind, root != place)
            .frame(
              width: root == place ? nil : frozen[root]?.width, height: root == place ? nil : frozen[root]?.height,
              alignment: .topLeading
            )
            // oxlint-disable-next-line visor/comments -- a ZStack is as big as its biggest child
            // A page behind takes only the room offered, so the size it froze at never widens the shown page.
            .frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .topLeading)
          }
        }
        .onGeometryChange(for: CGSize.self) {
          $0.size
        } action: {
          room.size = $0
        }
        .windowItems(app)
        // oxlint-disable-next-line visor/comments -- SwiftUI asks the root page about the Back button while a push starts
        // While a page is being pushed SwiftUI asks this one, and AppKit crashes over a second Back button in one toolbar.
        .navigationBarBackButtonHidden()
        .navigationDestination(for: Route.self) { route in
          let top = stack.last == route && !paneChrome

          RouteScreen(route: route)
            .opacity(top ? 1 : 0)
            .allowsHitTesting(top)
            .accessibilityHidden(!top)
            .environment(\.vimCovered, !top)
            .blursUnderModal()
            .windowItems(app)
            .environment(\.toolbarNarrow, narrow)
            .environment(\.toolbarRoomy, roomy)
            .toolbarTitleDisplayMode(.inline)
            .navigationBarBackButtonHidden()
        }
      }
      // oxlint-disable-next-line visor/comments -- NSSplitView gives a column at least its content's minimum width
      // A page wider than the room it has would otherwise push the sidebar off the window's leading edge.
      .frame(minWidth: 0, maxWidth: .infinity)
      .onGeometryChange(for: Bool.self) { [asideBreakpoint = desktopLayout.asideBreakpoint] in
        $0.size.width < asideBreakpoint
      } action: {
        narrow = $0
      }
      .onGeometryChange(for: Bool.self) { [room = JiraWatcher.room(on: place, pushed: !stack.isEmpty)] in
        $0.size.width >= room
      } action: {
        roomy = $0
      }
      .environment(\.toolbarNarrow, narrow)
      .environment(\.toolbarRoomy, roomy)
      .id(app.server?.origin.absoluteString ?? "")
      .vimFocusRing(!paneChrome && vimFocus.showsPaneBodyRing(for: .content), radius: Space.md)
      .vimArea(.content, dims: !paneChrome)
      .paneHost { PaneArea().windowItems(app) }
      .blursUnderModal()
    }
    .overlay(alignment: .topLeading) {
      SidebarLayerOverlay()
    }
    // oxlint-disable-next-line visor/comments -- AppKit times the sidebar slide itself
    // AppKit times the sidebar's slide itself, about 230 ms easing in and out, whatever animation SwiftUI passes.
    .animation(still ? nil : DeskMotion.panel, value: keyboard.columns)
    .followsDockedHistorySwipe()
    .paneOverlay()
    .environment(settings)
    .windowChrome(sidebar: keyboard.columns != .detailOnly)
    .receivesExtensionPicks(open: shownConversation)
    .overlay { TodoComposer().mounted(at: .overlays) }
    .overlay { MarkdownFocusLayer().mounted(at: .overlays) }
    .modifier(ChatFocusPanes())
    .overlay { PullCommentComposer().mounted(at: .overlays) }
    .background { IncomingPairing() }
    .modifier(WindowKeys(shownConversation: shownConversation))
    .modifier(PageKeys())
    .onChange(of: place, initial: true) { left, place in
      if left != place {
        frozen[left] = room.size
        drawers.slide.settleIfMoving(openWidth: drawers.navigationShown)
      }

      kept = Array((kept.filter { $0 != place } + [place]).suffix(3))
      frozen = frozen.filter { kept.contains($0.key) }
    }
    .onChange(of: app.server?.origin) {
      kept = []
      HistorySnapshotCache.shared.clear()
      for model in paneStore.models.values { model.history.forget() }
    }
    .modifier(DockedSpot())
    .onGeometryChange(for: Double.self) {
      $0.size.width
    } action: {
      drawers.window = $0
    }
    .talkDrawer()
    .savesSelection()
  }

  private var shownConversation: String? {
    let docked = paneStore.docked.navigation
    let place = docked.shown(among: app.tabs)

    guard case .conversation(let key)? = (docked.paths[place] ?? []).last else { return nil }

    return key
  }

  // oxlint-disable-next-line visor/comments -- a replaced SwiftUI NavigationStack clears its path binding on the way out
  // Each place's stack keeps its own path: switching places replaces the stack, and the one leaving clears
  // its path as it goes, which must not land on the place just opened, nor on the pane that has the keys once
  // the window is drawn as panes and this stack is the one leaving.
  private func path(of place: Place, in navigation: Navigation) -> Binding<[Route]> {
    Binding {
      paneStore.chrome ? [] : (navigation.paths[place] ?? [])
    } set: {
      if !paneStore.chrome, paneStore.docked.navigation === navigation,
        navigation.shown(among: app.tabs) == place
      {
        navigation.paths[place] = $0
      }
    }
  }
}

private struct DockedSpot: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore
  @Environment(Keyboard.self) private var keyboard

  func body(content: Content) -> some View {
    let docked = paneStore.docked
    let recording = !paneStore.chrome

    content
      .recordsHistory(docked, while: recording)
      .onChange(of: docked.navigation.spot(among: app.tabs), initial: true) { _, spot in
        if !paneStore.chrome, !(spot.path.last?.isConversation ?? false) { keyboard.focusing = false }
      }
  }
}

private struct SidebarLayerOverlay: View {
  @Environment(DrawerWidths.self) private var drawers
  @Environment(Keyboard.self) private var keyboard

  var body: some View {
    let slide = drawers.slide
    let openWidth = drawers.navigationShown
    let focusing = keyboard.focusing
    let shown = keyboard.sidebarShown

    SidebarLayerHost(
      slide: slide, openWidth: openWidth, wingInteractive: shown, hidden: focusing
    ) {
      SidebarView().mounted(at: .sidebar)
    }
    .frame(width: openWidth)
    .frame(maxHeight: .infinity)
    .ignoresSafeArea(.container, edges: .top)
    .overlay(alignment: .trailing) {
      if shown, !focusing, !slide.isMoving {
        DrawerHandle(drawer: drawers.navigation, shown: openWidth, edge: .trailing)
          .padding(.trailing, Space.floatInset - DrawerHandle.width / 2)
      }
    }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI lays a hidden view out again whenever the room it's offered changes
/// The room the shown page has, kept out of observation so a live resize or a sliding sidebar doesn't redraw the
/// workspace; a page sent behind keeps the room it had, so it isn't laid out again on every frame of either.
private final class PlaceRoom {
  var size = CGSize.zero
}

extension View {
  // oxlint-disable-next-line visor/comments -- SwiftUI toolbar item ordering for overlays
  /// SwiftUI lists a window's toolbar items outer view first, and an overlay's after the content's, so declaring them
  /// in an overlay puts them after the page's own items, Talk last.
  fileprivate func windowItems(_ app: AppModel) -> some View {
    modifier(WindowItems(app: app))
  }
}

private struct WindowItems: ViewModifier {
  let app: AppModel
  @Environment(PaneStore.self) private var paneStore
  @Environment(Keyboard.self) private var keyboard
  @Environment(\.toolbarRoomy) private var roomy

  func body(content: Content) -> some View {
    // oxlint-disable-next-line visor/comments -- SwiftUI toolbar ordering: the system title is the toolbar's flexible room
    // Pages title themselves with a toolbar item rather than the system title, which was the toolbar's flexible
    // room; declared outside the page, this room comes before the page's own items and keeps them trailing.
    content
      .modifier(WindowLeadingToolbar(app: app))
      .overlay {
        Group {
          Color.clear
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            .toolbar {
              let docked = paneStore.docked.navigation
              let place = docked.shown(among: app.tabs)
              let path = docked.paths[place] ?? []

              if keyboard.columns == .detailOnly {
                ToolbarItem(placement: .navigation) {
                  Button("Show sidebar", systemImage: "sidebar.left") { keyboard.toggleSidebar() }
                    .labelStyle(QuietIconLabel())
                    .buttonStyle(QuietButtonStyle())
                    .font(.system(size: 16))
                    .underPaneMap()
                    .vimLandingDim(.toolbar)
                    .hint("Show sidebar", action: "app.sidebar")
                }
                .sharedBackgroundVisibility(.hidden)
              }

              if path.last != .settings, !paneStore.chrome {
                // oxlint-disable-next-line visor/comments -- AppKit keeps the size it measured for an overflowed toolbar item
                // Two items rather than one that shrinks, which would stay in the overflow menu after a sudden resize.
                if roomy, let jira = app.dashboard?.jira, jira.enabled == true {
                  ToolbarItem(placement: .navigation) {
                    HStack(spacing: 0) {
                      ToolbarOverview()
                      JiraWatcher(jira: jira).padding(.leading, Space.xs)
                    }
                    .vimControls(.topBar)
                    .underPaneMap()
                    .vimLandingDim(.toolbar)
                  }
                  .sharedBackgroundVisibility(.hidden)
                } else {
                  ToolbarItem(placement: .navigation) {
                    ToolbarOverview()
                      .vimControls(.topBar)
                      .underPaneMap()
                      .vimLandingDim(.toolbar)
                  }
                  .sharedBackgroundVisibility(.hidden)
                }
              }

              ToolbarItem(placement: .primaryAction) { TrailingWindowTools() }
                .sharedBackgroundVisibility(.hidden)

              // oxlint-disable-next-line visor/comments -- AppKit toolbar inset at the window's edge
              // AppKit ends the toolbar 4 pt from the window's edge, so this sets the last button as far from the
              // window's side as from its top, in step with the rounded corner.
              ToolbarItem(placement: .primaryAction) {
                TalkButton().padding(.trailing, Space.xs / 2).underPaneMap().vimLandingDim(.toolbar)
              }
              .sharedBackgroundVisibility(.hidden)
            }
        }
        .mounted(at: .toolbar)
      }
  }
}

private struct WindowLeadingToolbar: ViewModifier {
  let app: AppModel
  @Environment(PaneStore.self) private var paneStore

  func body(content: Content) -> some View {
    content.toolbar {
      // oxlint-disable-next-line visor/comments -- SwiftUI puts a navigation stack's own back button before every item
      // The stack's own back button would come before the room kept for the window's buttons, under them.
      if let pop = popShown(app, in: paneStore) {
        ToolbarItem(placement: .navigation) {
          Button("Back", systemImage: "chevron.left", action: pop)
            .buttonStyle(ToolbarButtonStyle(iconOnly: true))
            .underPaneMap()
            .vimLandingDim(.toolbar)
            .hint("Back")
            .windowLightsClearance(forBack: true)
        }
        .sharedBackgroundVisibility(.hidden)
      }

      ToolbarSpacer(.flexible)
    }
  }
}

private struct TrailingWindowTools: View {
  @Environment(DrawerWidths.self) private var drawers
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var paneStore

  var body: some View {
    let showBell =
      keyboard.focusing || !drawers.slide.columnOpen
      || paneStore.sidebar.place == .code || DiffSidebarStore.shared.current != nil

    HStack(spacing: 0) {
      if showBell {
        NotificationsBell().buttonStyle(ToolbarButtonStyle(iconOnly: true))
          .underPaneMap()
          .vimLandingDim(.toolbar)
      }

      NewPaneToolbarButton().underPaneMap().vimLandingDim(.toolbar)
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
  @Environment(Keyboard.self) private var keyboard
  @Environment(\.accessibilityReduceMotion) private var still
  private var shown = ShownCommands()

  func body(content: Content) -> some View {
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
        ZStack {
          if CodeFinderState.shared.isOpen {
            CodeFinderView(state: CodeFinderState.shared).transition(DeskMotion.palette(still: still))
          }
        }
        .animation(DeskMotion.fade, value: CodeFinderState.shared.isOpen)
      }
      .overlay {
        if keyboard.guideOpen { KeyGuide(commands: shown.commands).transition(DeskMotion.dialog(still: still)) }
      }
      .animation(DeskMotion.fade, value: keyboard.guideOpen)
      .pictureLightbox()
  }
}

private struct WindowKeys: ViewModifier {
  let shownConversation: String?
  @Environment(Keyboard.self) private var keyboard
  private var shown = ShownCommands()

  init(shownConversation: String?) { self.shownConversation = shownConversation }

  func body(content: Content) -> some View {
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
  let conversation: ConversationKeys.Reach?
  let git: GitTarget?
  let pageBack: Bool?
  let pageForward: Bool?

  init(_ commands: KeyCommands, shown: String?) {
    self.shown = shown
    conversation = commands.conversationKeys?.reach
    git = commands.gitKeys?.target
    pageBack = commands.pageHistory?.canGoBack
    pageForward = commands.pageHistory?.canGoForward
  }
}

// oxlint-disable-next-line visor/comments -- a conversation opened from a place stands in for that place's page
/// Pops the shown place's stack, when its top page has somewhere to go back to: a conversation opened straight from a
/// place stands in for the place's own page.
private func popShown(_ app: AppModel, in paneStore: PaneStore) -> (() -> Void)? {
  let docked = paneStore.docked.navigation
  let place = docked.shown(among: app.tabs)
  let path = docked.paths[place] ?? []

  guard let top = path.last, !(top.isConversation && path.first == top), !paneStore.chrome else { return nil }

  return { if docked.paths[place]?.last == top { docked.paths[place]?.removeLast() } }
}

extension Route {
  fileprivate var isConversation: Bool {
    switch self {
    case .conversation, .linked: true
    default: false
    }
  }
}
