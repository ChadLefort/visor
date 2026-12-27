import SwiftUI
import VisorKit

struct PaneTabs: View {
  @Environment(AppModel.self) private var app
  @Environment(\.paneCue) private var cue
  @Environment(\.paneShown) private var shown
  let pane: PhonePane
  // oxlint-disable-next-line visor/comments -- VoiceOver and a keyboard pick a tab without touching what covers it
  // Set for a moment when the mascot's slot is picked without its button, as VoiceOver or a keyboard
  // can, so the bar picks the tab shown again after.
  @State private var mascotPicked = false
  @State private var picks = 0
  @State private var composed = 0
  // oxlint-disable-next-line visor/comments -- the bar runs to the screen's edge on an iPhone and is centered on a wide Duo
  /// How far iOS keeps the mascot's tab from the window's side. Kept here, so its button comes back in place.
  @State private var mascotInset = MascotButton.inset
  // oxlint-disable-next-line visor/comments -- iOS draws a new tab view once with its bar before it hides the bar
  /// Whether the pane has started to fade in, which one that opens beside another does so that bar is never seen.
  @State private var faded = false

  private enum Slot: Hashable {
    case place(Place)
    case mascot
  }

  private var tab: Place { pane.navigation.shown(among: app.tabs) }

  var body: some View {
    TabView(selection: selection) {
      ForEach(app.tabs) { place in
        Tab(value: Slot.place(place)) {
          NavigationStack(path: stack(place)) {
            Group {
              if place == .home { HomeView() } else { RouteScreen(route: place.path[0]) }
            }
            .routes()
            .ignoresOtherPanesKeyboard()
            .toolbarTitleDisplayMode(.inline)
            // oxlint-disable-next-line visor/comments -- SwiftUI's toolbarVisibility on a stack overrides a pushed screen's
            // On the root, since on the stack it overrides a directory's diff hiding the bar. Every tab says what the
            // selected one does, since iOS brings the bar up for a tab behind it too.
            .toolbarVisibility(barHidden(tab) ? .hidden : .automatic, for: .tabBar)
          }
          .id(app.server?.origin)
        } label: {
          Label {
            Text(place.title)
          } icon: {
            if let mark = place.mark {
              mark.tabIcon
            } else {
              Image(systemName: place.symbol).environment(\.symbolVariants, .none)
            }
          }
        }
        .accessibilityIdentifier("tab-\(place.rawValue)")
      }

      Tab(value: Slot.mascot, role: .prominent) {
        Color.clear
      } label: {
        Label {
          Text("Visor")
        } icon: {
          Image(uiImage: UIImage.mascotTab)
        }
        .accessibilityHidden(true)
      }
    }
    .tint(Palette.accent)
    // oxlint-disable-next-line visor/comments -- left automatic, iOS draws a hard band at the top and nothing at the tab bar
    // Left automatic, iOS draws a hard band and rule under the top bars and no fade above the tab bar.
    .scrollEdgeEffectStyle(.soft, for: .vertical)
    .sensoryFeedback(.selection, trigger: picks)
    .sensoryFeedback(.impact(weight: .light), trigger: composed)
    .overlay { if !barHidden(tab) { TabMascotButton(inset: $mascotInset).transition(.opacity) } }
    .animation(.snappy, value: barHidden(tab))
    .opacity(cue == nil || faded ? 1 : 0)
    .animation(.easeOut(duration: 0.2), value: faded)
    .task { faded = true }
  }

  private func barHidden(_ place: Place) -> Bool {
    cue != nil || !shown || app.selecting != nil || pane.navigation.paths[place]?.last?.hidesTabBar == true
  }

  private var selection: Binding<Slot> {
    Binding {
      mascotPicked ? .mascot : .place(tab)
    } set: { slot in
      // oxlint-disable-next-line visor/comments -- iOS leaves a bar that is still sliding away open to touches
      guard !barHidden(tab) else { return }

      switch slot {
      case .place(let place):
        if place != tab { picks += 1 }
        pane.navigation.tab = place
      case .mascot:
        mascotPicked = true
        if app.compose == nil {
          app.compose = NewChatRequest()
          composed += 1
        }
        Task { mascotPicked = false }
      }
    }
  }

  private func stack(_ place: Place) -> Binding<[Route]> {
    let navigation = pane.navigation

    return Binding {
      navigation.paths[place] ?? []
    } set: { path in
      let shown = navigation.paths[place] ?? []

      // oxlint-disable-next-line visor/comments -- a list's NavigationLink writes the path itself
      // A row writes the path itself, and one chat in two panes would keep two drafts of the same reply.
      if path.count > shown.count, case .conversation(let key)? = path.last, app.panes.focusOther(showing: key) {
        return
      }

      if path != shown { navigation.paths[place] = path }
    }
  }
}

extension UIImage {
  @MainActor static var mascotTab: UIImage {
    let theme = ThemeStore.shared.theme.id

    if let drawn = mascotTabs[theme] { return drawn }

    let renderer = ImageRenderer(content: MascotMark(halo: 0).frame(width: 36, height: 36))

    renderer.scale = 3

    let drawn = (renderer.uiImage ?? UIImage()).withRenderingMode(.alwaysOriginal)

    mascotTabs[theme] = drawn

    return drawn
  }

  @MainActor private static var mascotTabs: [String: UIImage] = [:]
}
