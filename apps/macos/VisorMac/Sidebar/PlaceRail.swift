import SwiftUI
import VisorKit

struct PlaceRail: View {
  static let width: CGFloat = 60 - Space.floatInset
  static let gap = Space.xxs
  static let groupGap = 2 * gap + 1
  @Environment(PaneStore.self) private var paneStore

  var body: some View {
    let sidebar = paneStore.sidebar

    RailPlaces(here: SidebarGoing.shared.place ?? (sidebar.settings ? nil : sidebar.place))
  }
}

private struct RailPlaces: View {
  let here: Place?
  @Environment(AppModel.self) private var app
  @State private var settings = SettingsStore()
  @State private var reorder = Reorder()
  @Environment(\.accessibilityReduceMotion) private var still
  @Namespace private var lit

  var body: some View {
    let groups = PlaceStore.shared.rail(app.dashboard?.sidebar, reachable: app.reachable)
    let places = groups.flatMap(\.self)
    let starts = Set(groups.dropFirst().compactMap(\.first))

    VStack(spacing: 0) {
      SidebarToggleTile().padding(.bottom, Space.xs)

      ScrollView {
        VStack(spacing: PlaceRail.gap) {
          ForEach(reorder.arranged(places, id: \.rawValue)) { place in
            RailTile(place: place, here: here == place, count: count(place), lit: lit) {
              SidebarGoing.shared.go(place.path)
            }
            .paneDragMark(place)
            .padding(.top, starts.contains(place) ? PlaceRail.groupGap : 0)
            .overlay(alignment: .top) {
              if starts.contains(place) {
                Rectangle().fill(Palette.text.opacity(0.08)).frame(width: 24, height: 1).padding(.top, PlaceRail.gap)
              }
            }
            .reorderItem(place.rawValue, disabled: place == .home || place.view.map(Rail.phoneOnly) == true)
            .paneDragSource(place, leaving: reorder)
            .itemActions { actions(place) }
          }
        }
        .reorderArea(reorder, order: places.map(\.rawValue)) { order in await save(order, shown: places) }
        .frame(maxWidth: .infinity)
      }
      .scrollIndicators(.never)
      .scrollEdgeFades()

      SettingsButton(lit: lit).padding(.vertical, SidebarPanel.footerSide)
    }
    .animation(still ? nil : DeskMotion.enter, value: here)
    .frame(width: PlaceRail.width)
    .focusable()
    .focusEffectDisabled()
    .onKeyPress(.downArrow) { step(1, in: places) }
    .onKeyPress(.upArrow) { step(-1, in: places) }
    .focusSection()
  }

  private func step(_ by: Int, in places: [Place]) -> KeyPress.Result {
    guard !places.isEmpty else { return .ignored }

    let at = here.flatMap(places.firstIndex) ?? (by > 0 ? -1 : places.count)

    SidebarGoing.shared.go(places[min(max(at + by, 0), places.count - 1)].path)

    return .handled
  }

  private func count(_ place: Place) -> Int? {
    let count =
      switch place {
      case .todos: TodoGroups(app.dashboard?.todos ?? []).today.count
      case .github: app.live.needs.rows.count { $0.needMark == .github }
      default: 0
      }

    return count > 0 ? count : nil
  }

  @ViewBuilder
  private func actions(_ place: Place) -> some View {
    Button("Open \(place.title)", systemImage: "arrow.up.forward.square") { SidebarGoing.shared.go(place.path) }

    if let view = place.view, !Rail.locked(view), !Rail.phoneOnly(view) {
      Divider()
      Button("Hide from the rail", systemImage: "eye.slash") {
        Task {
          await settings.turn(view, on: false, app: app)
          report()
        }
      }
    }
  }

  private func save(_ dropped: [String], shown: [Place]) async {
    await settings.load(app.queries)

    let order = settings.railOrder
    let listed = Set(shown.filter { $0 != .home }.compactMap(\.view))
    let rows = dropped.compactMap { Place(rawValue: $0)?.view }.filter(listed.contains)
      .compactMap { order.firstIndex(of: $0) }

    await settings.saveRail(Rail.rebuilt(order, rows: rows, listed: listed.contains), app: app)
    report()
  }

  private func report() {
    guard let failure = settings.failure else { return }

    app.failure = "Couldn't change the rail: \(failure)"
    settings.failure = nil
  }
}

struct RailTile: View {
  static let size = CGSize(width: 44, height: 40)
  let place: Place
  let here: Bool
  let count: Int?
  let lit: Namespace.ID
  let open: () -> Void

  var body: some View {
    Button(action: open) {
      Group {
        if let mark = place.mark {
          mark.image.renderingMode(.template).resizable().scaledToFit().frame(width: 18, height: 18)
        } else {
          Image(systemName: place.symbol).font(.system(size: 17))
        }
      }
      .frame(width: Self.size.width, height: Self.size.height)
    }
    .buttonStyle(RailTileStyle(here: here, lit: lit))
    .countBadge(count)
    .hint(place.title, placement: .beside)
    .accessibilityValue(count.map { place == .todos ? "\($0) due today" : "\($0) waiting on you" } ?? "")
    .accessibilityAddTraits(here ? .isSelected : [])
  }
}

private struct RailTileStyle: ButtonStyle {
  let here: Bool
  let lit: Namespace.ID
  @Environment(VimFocus.self) private var vimFocus
  @State private var hovered = false

  func makeBody(configuration: Configuration) -> some View {
    let shape = RoundedRectangle(cornerRadius: Space.md, style: .continuous)

    configuration.label
      .foregroundStyle(here ? Palette.accent : hovered ? Palette.text : Palette.muted)
      .animation(nil, value: here)
      .background {
        if here {
          shape.fill(Palette.accent.opacity(0.14)).matchedGeometryEffect(id: "here", in: lit)
        } else {
          shape.fill(Palette.text.opacity(hovered || configuration.isPressed ? 0.06 : 0))
        }
      }
      .contentShape(.rect(cornerRadius: Space.md, style: .continuous))
      .vimFocusRing(here && vimFocus.showsRing(in: .rail), in: shape)
      .onHover { hovered = $0 }
      .animation(DeskMotion.hover, value: hovered)
  }
}

private struct SettingsButton: View {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore
  let lit: Namespace.ID

  var body: some View {
    let open = SidebarGoing.shared.place == nil && paneStore.sidebar.settings

    Button {
      let docked = paneStore.docked.navigation
      let place = paneStore.sidebar.place

      if docked.paths[place]?.last == .settings {
        docked.paths[place]?.removeLast()
      } else if app.path.last == .settings {
        app.path.removeLast()
      } else {
        app.showSettings()
      }
    } label: {
      Image(systemName: "gearshape").font(.system(size: 17))
        .frame(width: SidebarPanel.footerTile, height: SidebarPanel.footerTile)
    }
    .buttonStyle(RailTileStyle(here: open, lit: lit))
    .hint("Settings", action: "mac.settings", placement: .beside)
    .accessibilityAddTraits(open ? .isSelected : [])
  }
}

private struct SidebarToggleTile: View {
  @Environment(Keyboard.self) private var keyboard

  var body: some View {
    let folded = !keyboard.sidebarShown
    let title = folded ? "Show sidebar" : "Hide sidebar"

    Button {
      keyboard.toggleSidebar()
    } label: {
      Image(systemName: "sidebar.left").font(.system(size: 17)).frame(width: 36, height: 36)
    }
    .buttonStyle(QuietButtonStyle(selected: folded))
    .hint(title, action: "app.sidebar", placement: .beside)
  }
}

struct RailMascot: View {
  private static let size: CGFloat = 32
  @Environment(AppModel.self) private var app
  @Environment(TalkPanel.self) private var talkPanel

  var body: some View {
    let open = talkPanel.drawer != nil

    Button {
      app.toggleTalkDrawer()
    } label: {
      MascotMark(halo: 0)
        .frame(width: Self.size, height: Self.size)
        // oxlint-disable-next-line visor/comments -- mascot cells sit 1/64 above the 64x64 frame centre
        .offset(y: Self.size / 64)
        .background { if open { Circle().fill(Palette.accent.opacity(0.22)) } }
        .overlay { if open { Circle().strokeBorder(Palette.accent.opacity(0.5)) } }
        .frame(width: PlaceRail.width, height: SidebarPanel.headerRow)
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Talk to Visor")
    .accessibilityAddTraits(open ? .isSelected : [])
    .hint("Talk to Visor", keys: TalkHotKey.label, placement: .beside)
  }
}
