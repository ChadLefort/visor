import SwiftUI
import VisorKit

enum PaneLook {
  static let radius = 14.0
  static let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)

  static func ring(active: Bool, strong: Bool) -> Color { Palette.accent.opacity(strong ? 1 : active ? 0.6 : 0.3) }

  static func fill(floating: Bool) -> Color { floating ? .clear : Palette.bg }

  static func sidebarWidth(in paneWidth: Double?) -> CGFloat {
    let rail = SidebarPanel.railEdge
    let least = SidebarLimits.shared.navigation.min - rail
    let ideal = SidebarLimits.shared.navigation.default - rail

    return min(ideal, max(least, ((paneWidth ?? 640) * 0.36).rounded()))
  }
}

struct PaneRoot: View {
  let model: PaneModel
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var store
  @Environment(Keyboard.self) private var keyboard
  @Environment(VimFocus.self) private var vimFocus
  @State private var hovering = false
  @State private var width: Double?
  @State private var measured = WidthBox()

  var body: some View {
    let floating = store.floats(model.id)
    let focused = store.leads(model.id)
    let dragging = !floating && PaneDrag.shared.item?.pane == model.id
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
    .overlay {
      if !floating { PaneEdge(focused: focused, jumped: store.vimJumped == model.id) }
    }
    .vimFocusRing(!floating && vimFocus.showsPaneBodyRing(for: .pane(model.id)), in: shape)
    .paneWindow(model, floating: floating)
    .overlay { PanePulseEdge(pane: model.id, radius: radius) }
    .vimArea(.pane(model.id), dims: false)
    .opacity(dragging ? 0.4 : 1)
    .animation(DeskMotion.hover, value: dragging)
    .onHover { hovering = $0 }
    .onChange(of: floating) { hovering = false }
    .onGeometryChange(for: Double.self) {
      $0.size.width
    } action: {
      measured.value = $0

      if !store.isResizingDivider, width != $0 { width = $0 }
    }
    .onChange(of: PaneDividerOverlay.shared.resizeRevision) {
      if let latest = measured.value, width != latest { width = latest }
    }
    .recordsHistory(model, while: model.isPage)
    .environment(\.paneWidth, paneWidth)
    .environment(\.paneModel, model)
    .environment(\.paneFocused, focused)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(label(store))
    .accessibilityAddTraits(focused ? .isSelected : [])
    .modifier(PaneCover(pane: model.id, floating: floating))
  }

  private func label(_ store: PaneStore) -> String {
    let face = app.face(of: model)
    let place = store.number(of: model.id).map { "Pane \($0) of \(store.shown.panes.count)" }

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

private struct PaneEdge: View {
  let focused: Bool
  let jumped: Bool
  @Environment(\.appearsActive) private var active
  @Environment(\.colorSchemeContrast) private var contrast
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    let strong = contrast == .increased || jumped
    let hidden = PaneDividerOverlay.shared.suppressesEdge

    ZStack {
      PaneLook.shape.strokeBorder(edge(strong), lineWidth: (focused && strong) || jumped ? 1.5 : 1)

      if focused, active, !strong {
        PaneLook.shape.inset(by: 1).strokeBorder(Palette.accent.opacity(0.4), lineWidth: 0.5)
      }
    }
    .opacity(hidden ? 0 : 1)
    .animation(still ? nil : DeskMotion.hover, value: focused)
    .animation(still ? nil : DeskMotion.hover, value: jumped)
    .allowsHitTesting(false)
  }

  private func edge(_ strong: Bool) -> Color {
    if jumped { return Palette.accent }

    guard focused else { return Palette.text.opacity(strong ? 0.2 : 0.07) }

    return PaneLook.ring(active: active, strong: strong)
  }
}

private struct PaneBody: View {
  let model: PaneModel
  let focused: Bool
  let floating: Bool
  @Environment(PaneStore.self) private var store
  @Environment(Keyboard.self) private var keyboard

  var body: some View {
    let replacing = model.replacing

    ZStack {
      content(active: focused && !replacing)
        .opacity(replacing ? 0 : 1)
        .allowsHitTesting(!replacing)
        .accessibilityHidden(replacing)

      if replacing {
        PanePicker(model: model, focused: true)
          .onChange(of: focused) { _, now in
            if !now { store.keepContent(model.id) }
          }
      }
    }
  }

  @ViewBuilder
  private func content(active: Bool) -> some View {
    switch model.showing {
    case .empty: PanePicker(model: model, focused: focused)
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

private struct PanePage: View {
  let model: PaneModel
  let floating: Bool
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var store
  @Environment(\.paneWidth) private var paneWidth

  var body: some View {
    let navigation = model.navigation
    let place = navigation.shown(among: app.tabs)
    let stack = navigation.paths[place] ?? []

    NavigationStack(path: path(of: place, in: navigation)) {
      Group {
        if let root = place.path.first { RouteScreen(route: root) } else { HomeView() }
      }
      .opacity(stack.isEmpty ? 1 : 0)
      .allowsHitTesting(stack.isEmpty)
      .accessibilityHidden(!stack.isEmpty)
      .environment(\.vimCovered, !stack.isEmpty)
      // oxlint-disable-next-line visor/comments -- SwiftUI asks the root page about the Back button while a push starts
      // While a page is being pushed SwiftUI asks this one, and AppKit crashes over a second Back button in one toolbar.
      .navigationBarBackButtonHidden()
      .navigationDestination(for: Route.self) { route in
        let top = stack.last == route

        screen(route)
          .opacity(top ? 1 : 0)
          .allowsHitTesting(top)
          .accessibilityHidden(!top)
          .environment(\.vimCovered, !top)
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
        SettingsSidebar()
          .padding(.horizontal, Space.xs)
          .padding(.top, Space.sm)
          .frame(width: PaneLook.sidebarWidth(in: paneWidth))
          .windowSurface(Palette.named("sidebar"), in: .rect)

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
