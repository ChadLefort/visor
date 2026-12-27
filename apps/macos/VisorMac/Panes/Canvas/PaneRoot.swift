import SwiftUI
import VisorKit

enum PaneLook {
  static let radius = 14.0
  static let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)

  static func ring(active: Bool, strong: Bool) -> Color { Palette.accent.opacity(strong ? 1 : active ? 0.6 : 0.3) }

  static func edge(focused: Bool, active: Bool, strong: Bool) -> Color {
    focused ? ring(active: active, strong: strong) : Palette.text.opacity(strong ? 0.2 : 0.07)
  }

  static func fill(floating: Bool) -> Color { floating ? .clear : Palette.bg }

  static func sidebarWidth(in paneWidth: Double?) -> CGFloat {
    let rail = SidebarPanel.railEdge
    let least = SidebarLimits.shared.navigation.min - rail
    let ideal = SidebarLimits.shared.navigation.default - rail

    return min(ideal, max(least, ((paneWidth ?? 640) * 0.36).rounded()))
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI skips a child view whose stored values are the ones it had
/// Every change to a tab, a drag or the vim cursor runs this for each pane, and it hands the page only what those
/// say about its own pane, so a pane nothing happened to stops here.
struct PaneRoot: View {
  let model: PaneModel
  @Environment(PaneStore.self) private var store
  @Environment(VimFocus.self) private var vimFocus

  var body: some View {
    let floating = store.floats(model.id)
    let tab = store.outline.shown

    PaneFrameView(
      model: model, floating: floating, focused: store.leads(model.id),
      shown: floating || tab.maximized.map { $0 == model.id } ?? tab.panes.contains(model.id),
      dragging: !floating && PaneDrag.shared.item?.pane == model.id,
      ringed: !floating && vimFocus.showsPaneBodyRing(for: .pane(model.id)))
  }
}

private struct PaneFrameView: View {
  let model: PaneModel
  let floating: Bool
  let focused: Bool
  let shown: Bool
  let dragging: Bool
  let ringed: Bool
  @Environment(PaneStore.self) private var store
  @Environment(Keyboard.self) private var keyboard
  @State private var hovering = false
  @State private var width: Double?
  @State private var measured = WidthBox()

  var body: some View {
    let radius = floating ? 0 : PaneLook.radius
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
    let paneWidth =
      width ?? (floating ? nil : store.shown.frames(in: store.bounds).panes[model.id].map { Double($0.width) })

    VStack(spacing: 0) {
      if !floating, !(focused && keyboard.focusing) {
        PaneHeader(model: model, focused: focused, pointed: hovering)
      }

      PaneBody(model: model, focused: focused, floating: floating)
        .frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .topLeading)
        .followsHistorySwipe(pane: model.id)
        .clipped()
    }
    .frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .topLeading)
    .windowSurface(PaneLook.fill(floating: floating), in: shape)
    .clipShape(shape)
    .vimFocusRing(ringed, in: shape)
    .paneWindow(model, floating: floating)
    .overlay { PanePulseEdge(pane: model.id, radius: radius) }
    .vimArea(.pane(model.id), dims: false)
    .opacity(dragging ? 0.4 : 1)
    .animation(dragging ? DeskMotion.hover : nil, value: dragging)
    .onPointer { hovering = $0 }
    .onChange(of: floating) { hovering = false }
    .onGeometryChange(for: Double.self) {
      $0.size.width
    } action: {
      measured.value = $0

      if !PaneDividerOverlay.shared.resizing, width != $0 { width = $0 }
    }
    .onChange(of: PaneDividerOverlay.shared.resizeRevision) {
      if let latest = measured.value, width != latest { width = latest }
    }
    .recordsHistory(model, while: model.isPage)
    .environment(\.paneWidth, paneWidth)
    .environment(\.paneModel, model)
    .environment(\.paneFocused, focused)
    .environment(\.paneShown, shown)
    .modifier(PaneSpoken(model: model, focused: focused))
    .modifier(PaneCover(pane: model.id, floating: floating))
  }
}

private struct PaneSpoken: ViewModifier {
  let model: PaneModel
  let focused: Bool
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var store

  func body(content: Content) -> some View {
    content
      .accessibilityElement(children: .contain)
      .accessibilityLabel(label)
      .accessibilityAddTraits(focused ? .isSelected : [])
  }

  private var label: String {
    let face = app.face(of: model)
    let panes = store.outline.shown.panes
    let place = panes.firstIndex(of: model.id).map { "Pane \($0 + 1) of \(panes.count)" }

    return [place ?? "Pane in its own window", face.title, face.subtitle].compactMap(\.self).filter { !$0.isEmpty }
      .joined(separator: ", ")
  }
}

extension View {
  // oxlint-disable-next-line visor/comments -- AppKit backs an inspector column with Liquid Glass of its own
  /// AppKit backs an inspector column with glass of its own, so the column paints the surface it stands on: the
  /// window's backdrop, and inside a pane the pane's fill over it.
  func inspectorSurface() -> some View { modifier(InspectorSurface()) }
}

private struct InspectorSurface: ViewModifier {
  @Environment(PaneStore.self) private var store
  @Environment(\.paneModel) private var pane

  func body(content: Content) -> some View {
    let floating = pane.map { store.floats($0.id) } ?? true

    content.background {
      WindowBackdrop()
        .overlay { Color.clear.windowSurface(PaneLook.fill(floating: floating), in: .rect) }
        .ignoresSafeArea()
    }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI builds a view again when an if around it takes the other branch
/// What comes over a pane's page: the dimming of the panes the vim cursor isn't in, and in a window of its own the
/// blur and picture viewer the main window has. The page stays out of every `if`, so it isn't built again when it
/// floats or docks.
private struct PaneCover: ViewModifier {
  let pane: PaneID
  let floating: Bool
  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  @Environment(VimFocus.self) private var vimFocus

  func body(content: Content) -> some View {
    let blurred = floating && WindowModal.active(in: app, keyboard: keyboard)?.blursContent == true
    let area = VimArea.pane(pane)

    content
      .vimLandingDim(floating ? vimFocus.landed ?? area : area)
      .blur(radius: blurred ? 6 : 0)
      .animation(DeskMotion.fade, value: blurred)
      .overlay {
        if floating { Color.clear.allowsHitTesting(false).pictureLightbox() }
      }
  }
}

private final class WidthBox {
  var value: Double?
}

struct PaneEdge: View {
  let pane: PaneID
  @Environment(\.appearsActive) private var active
  @Environment(\.colorSchemeContrast) private var contrast
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    let store = PaneStore.shared
    let focused = store.leads(pane)
    let jumped = store.vimJumped == pane
    let dragging = PaneDrag.shared.item?.pane == pane
    let strong = contrast == .increased || jumped

    ZStack {
      PaneLook.shape.strokeBorder(
        jumped ? Palette.accent : PaneLook.edge(focused: focused, active: active, strong: strong),
        lineWidth: (focused && strong) || jumped ? 1.5 : 1)

      if focused, active, !strong {
        PaneLook.shape.inset(by: 1).strokeBorder(Palette.accent.opacity(0.4), lineWidth: 0.5)
      }
    }
    .opacity(dragging ? 0.4 : 1)
    .animation(still ? nil : DeskMotion.hover, value: focused)
    .animation(still ? nil : DeskMotion.hover, value: jumped)
    .animation(dragging ? DeskMotion.hover : nil, value: dragging)
    .vimLandingDim(.pane(pane))
    .environment(\.vimKeys, VimFocus.shared)
    .accessibilityHidden(true)
  }
}

private struct PaneBody: View {
  private static let patience = Duration.milliseconds(400)

  let model: PaneModel
  let focused: Bool
  let floating: Bool
  @Environment(PaneStore.self) private var store
  @Environment(Keyboard.self) private var keyboard

  var body: some View {
    let picking = model.picking

    FilledSpace {
      if !model.waiting {
        content(active: focused && !picking)
          .opacity(picking ? 0 : 1)
          .allowsHitTesting(!picking)
          .accessibilityHidden(picking)
      }

      if picking {
        PanePicker(model: model, focused: focused || model.replacing || model.arriving)
          .allowsHitTesting(!model.arriving)
          .onChange(of: focused) { _, now in
            if !now { store.keepContent(model.id) }
          }
      }
    }
    .background {
      if !model.waiting { Color.clear.afterFirstFrame { store.openNextWaiting() } }
    }
    .onChange(of: focused) { _, now in if now { model.waiting = false } }
    .onChange(of: model.arriving && model.settled) { _, arrived in
      if arrived { store.arrive(model.id) }
    }
    .task(id: model.arriving) {
      guard model.arriving else { return }

      try? await Task.sleep(for: Self.patience)
      store.arrive(model.id)
    }
  }

  @ViewBuilder
  private func content(active: Bool) -> some View {
    switch model.showing {
    case .empty: EmptyView()
    case .newChat: PaneNewChat(model: model, focused: active)
    case .terminal(let terminal):
      TerminalPane(
        model: terminal, active: active, onNavigate: { keyboard.preferences.vim && PaneKeys.navigate($0) })
    case .rex(let rex): RexWindowPaneView(model: rex, pane: model, active: active)
    case .browser(let browser): BrowserPaneView(model: browser, pane: model.id)
    case .tools(let tools): BrowserToolsPane(model: tools)
    case .device(let device): DevicePane(model: device, pane: model.id)
    case .vmDesktop(let desktop): VmDesktopPane(model: desktop)
    case .page: PanePage(model: model, floating: floating)
    }
  }
}

private struct PaneSettingsSidebar: View {
  @Environment(\.paneWidth) private var paneWidth

  var body: some View {
    SettingsSidebar()
      .padding(.horizontal, Space.xs)
      .padding(.top, Space.sm)
      .frame(width: PaneLook.sidebarWidth(in: paneWidth))
      .windowSurface(Palette.named("sidebar"), in: .rect)
  }
}

private struct PanePage: View {
  let model: PaneModel
  let floating: Bool
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var store

  var body: some View {
    let navigation = model.navigation
    let place = navigation.shown(among: app.tabs)

    NavigationStack(path: path(of: place, in: navigation)) {
      Group {
        if let root = place.path.first { RouteScreen(route: root) } else { HomeView() }
      }
      .modifier(ShownOnTop(route: nil, place: place, model: model))
      // oxlint-disable-next-line visor/comments -- SwiftUI asks the root page about the Back button while a push starts
      // While a page is being pushed SwiftUI asks this one, and AppKit crashes over a second Back button in one toolbar.
      .navigationBarBackButtonHidden()
      .navigationDestination(for: Route.self) { route in
        screen(route)
          .modifier(ShownOnTop(route: route, place: place, model: model))
          .environment(\.paneDepth, (navigation.paths[place]?.firstIndex(of: route) ?? 0) + 1)
          .navigationBarBackButtonHidden()
      }
    }
    .id("\(app.server?.origin.absoluteString ?? "") \(place.rawValue)")
  }

  @ViewBuilder
  private func screen(_ route: Route) -> some View {
    if route == .settings, !store.ownsSidebar(model) {
      HStack(spacing: 0) {
        PaneSettingsSidebar()

        Rectangle().fill(Palette.borderSubtle).frame(width: 1)

        RouteScreen(route: route)
      }
    } else {
      RouteScreen(route: route)
    }
  }

  // oxlint-disable-next-line visor/comments -- a replaced SwiftUI NavigationStack clears its path binding on the way out
  /// A stack that is replaced when its pane changes place, leaves pane mode or floats clears its path as it goes,
  /// which the pane keeps.
  private func path(of place: Place, in navigation: Navigation) -> Binding<[Route]> {
    Binding {
      navigation.paths[place] ?? []
    } set: {
      let live =
        store.models[model.id] === model && store.floats(model.id) == floating
        && (floating || (store.chrome && store.shown.panes.contains(model.id)))

      if live, navigation.shown(among: app.tabs) == place { navigation.paths[place] = $0 }
    }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI can build a pushed page with the destination closure from before the push
/// Shows a page only while it is the top of its place's stack. SwiftUI can build a pushed page with the closure from
/// before the push, so the page reads the path itself rather than taking what that closure captured.
private struct ShownOnTop: ViewModifier {
  let route: Route?
  let place: Place
  let model: PaneModel

  func body(content: Content) -> some View {
    let path = model.navigation.paths[place] ?? []
    let top = path.last == route

    content.shownOnTop(top)
      .onChange(of: top ? path : nil, initial: true) { _, path in
        if let path { model.land(on: place, path) }
      }
  }
}
