import SwiftUI
import VisorKit

enum PaneLook {
  static let radius = 14.0
  static let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
}

struct PaneRoot: View {
  let model: PaneModel
  @Environment(AppModel.self) private var app
  @State private var hovering = false
  @State private var width: Double?

  var body: some View {
    let store = PaneStore.shared
    let floating = store.floats(model.id)
    let focused = store.leads(model.id)
    let radius = floating ? 0 : PaneLook.radius
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)

    VStack(spacing: 0) {
      if !floating { PaneHeader(model: model, focused: focused, pointed: pointed(store)) }

      PaneBody(model: model, focused: focused)
        .frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .topLeading)
        .clipped()
    }
    .frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .topLeading)
    .windowSurface(floating ? .clear : Palette.panel, in: shape)
    .clipShape(shape)
    .overlay {
      if !floating { PaneEdge(focused: focused) }
    }
    .paneWindow(model, floating: floating)
    .overlay { PanePulseEdge(pane: model.id, radius: radius) }
    .onHover { hovering = $0 }
    .onGeometryChange(for: Double.self) {
      $0.size.width
    } action: {
      width = $0
    }
    .onChange(of: History.Spot(place: app.place(in: model), path: app.pages(in: model)), initial: true) { _, spot in
      if model.isPage { model.history.saw(spot) }
    }
    .environment(\.paneWidth, width)
    .environment(\.paneModel, model)
    .environment(\.paneFocused, focused)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(label(store))
    .accessibilityAddTraits(focused ? .isSelected : [])
  }

  private func pointed(_ store: PaneStore) -> Bool {
    #if DEBUG
      if store.hoverForCapture == model.id { return true }
    #endif

    return hovering
  }

  private func label(_ store: PaneStore) -> String {
    let face = app.face(of: model)
    let place = store.number(of: model.id).map { "Pane \($0) of \(store.shown.panes.count)" }

    return [place ?? "Pane in its own window", face.title, face.subtitle].compactMap(\.self).filter { !$0.isEmpty }
      .joined(separator: ", ")
  }
}

private struct PaneEdge: View {
  let focused: Bool
  @Environment(\.appearsActive) private var active
  @Environment(\.colorSchemeContrast) private var contrast

  var body: some View {
    let strong = contrast == .increased

    ZStack {
      PaneLook.shape.strokeBorder(edge(strong), lineWidth: focused && strong ? 1.5 : 1)

      if focused, active, !strong {
        PaneLook.shape.inset(by: 1).strokeBorder(Palette.accent.opacity(0.4), lineWidth: 0.5)
      }
    }
    .animation(DeskMotion.hover, value: focused)
    .allowsHitTesting(false)
  }

  private func edge(_ strong: Bool) -> Color {
    guard focused else { return Palette.text.opacity(strong ? 0.2 : 0.07) }

    return Palette.accent.opacity(strong ? 1 : active ? 0.6 : 0.3)
  }
}

private struct PaneBody: View {
  let model: PaneModel
  let focused: Bool

  var body: some View {
    switch model.showing {
    case .empty: PanePicker(model: model, focused: focused)
    case .newChat: PaneNewChat(model: model, focused: focused)
    case .terminal(let terminal): TerminalPane(model: terminal, active: focused)
    case .page: PanePage(model: model)
    }
  }
}

private struct PanePage: View {
  let model: PaneModel
  @Environment(AppModel.self) private var app

  var body: some View {
    let navigation = model.navigation
    let place = navigation.shown(among: app.tabs)

    NavigationStack(path: path(of: place, in: navigation)) {
      Group {
        if let root = place.path.first { RouteScreen(route: root) } else { HomeView() }
      }
      .navigationDestination(for: Route.self) { route in
        RouteScreen(route: route)
          .environment(\.paneDepth, (navigation.paths[place]?.firstIndex(of: route) ?? 0) + 1)
          // oxlint-disable-next-line visor/comments -- a pushed SwiftUI destination is drawn with no background of its own
          // A pushed page is drawn over the one under it with nothing behind it, so it takes the pane's surface.
          .background { Color.clear.windowSurface(Palette.panel, in: Rectangle()) }
          .navigationBarBackButtonHidden()
      }
    }
    .id("\(app.server?.origin.absoluteString ?? "") \(place.rawValue)")
    .scrollEdgeEffectStyle(.soft, for: .top)
  }

  // oxlint-disable-next-line visor/comments -- a replaced SwiftUI NavigationStack clears its path binding on the way out
  /// A stack that is replaced when its pane changes place clears its path as it goes, which that place keeps.
  private func path(of place: Place, in navigation: Navigation) -> Binding<[Route]> {
    Binding {
      navigation.paths[place] ?? []
    } set: {
      if navigation.shown(among: app.tabs) == place { navigation.paths[place] = $0 }
    }
  }
}
