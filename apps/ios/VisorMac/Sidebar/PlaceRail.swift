import SwiftUI
import VisorKit

struct PlaceRail: View {
  static let width: CGFloat = 60 - Space.floatInset
  private static let gap = Space.xxs
  @Environment(AppModel.self) private var app
  @State private var settings = SettingsStore()
  @State private var reorder = Reorder()
  @Environment(\.accessibilityReduceMotion) private var still
  @Namespace private var lit

  var body: some View {
    let groups = PlaceStore.shared.rail(app.dashboard?.sidebar, reachable: app.reachable)
    let places = groups.flatMap(\.self)
    let starts = Set(groups.dropFirst().compactMap(\.first))
    let here = app.path.last == .settings ? nil : app.shownTab

    VStack(spacing: 0) {
      SidebarToggleTile(folded: !Keyboard.shared.sidebarShown).padding(.bottom, Space.xs)

      ScrollView {
        VStack(spacing: Self.gap) {
          ForEach(reorder.arranged(places, id: \.rawValue)) { place in
            RailTile(place: place, here: here == place, count: count(place), lit: lit) { app.show(place.path) }
              .padding(.top, starts.contains(place) ? 2 * Self.gap + 1 : 0)
              .overlay(alignment: .top) {
                if starts.contains(place) {
                  Rectangle().fill(Palette.text.opacity(0.08)).frame(width: 24, height: 1).padding(.top, Self.gap)
                }
              }
              .reorderItem(place.rawValue, disabled: place == .home)
              .itemActions { actions(place) }
          }
        }
        .reorderArea(reorder, order: places.map(\.rawValue)) { order in await save(order, shown: places) }
        .frame(maxWidth: .infinity)
      }
      .scrollIndicators(.never)

      SettingsButton(lit: lit).padding(.vertical, Space.sm)
    }
    .animation(still ? nil : DeskMotion.enter, value: here)
    .frame(width: Self.width)
    .focusable()
    .focusEffectDisabled()
    .onKeyPress(.downArrow) { step(1, in: places, from: here) }
    .onKeyPress(.upArrow) { step(-1, in: places, from: here) }
    .focusSection()
  }

  private func step(_ by: Int, in places: [Place], from here: Place?) -> KeyPress.Result {
    guard !places.isEmpty else { return .ignored }

    let at = here.flatMap(places.firstIndex) ?? (by > 0 ? -1 : places.count)

    app.show(places[min(max(at + by, 0), places.count - 1)].path)

    return .handled
  }

  private func count(_ place: Place) -> Int? {
    guard place == .todos else { return nil }

    let due = TodoGroups(app.dashboard?.todos ?? []).today.count

    return due > 0 ? due : nil
  }

  @ViewBuilder
  private func actions(_ place: Place) -> some View {
    Button("Open \(place.title)", systemImage: place.symbol) { app.show(place.path) }

    if let view = place.view, !Rail.locked(view) {
      Divider()
      Button("Hide from the Rail", systemImage: "eye.slash") {
        Task {
          await settings.turn(view, on: false, app: app)
          report()
        }
      }
    }
  }

  private func save(_ dropped: [String], shown: [Place]) async {
    await settings.load(app.client)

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

private struct RailTile: View {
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
    .overlay(alignment: .topTrailing) {
      if let count { RailCount(count: count).padding(2) }
    }
    .help(place.title)
    .accessibilityLabel(count.map { "\(place.title), \($0) due today" } ?? place.title)
    .accessibilityAddTraits(here ? .isSelected : [])
  }
}

private struct RailTileStyle: ButtonStyle {
  let here: Bool
  let lit: Namespace.ID
  @State private var hovered = false

  func makeBody(configuration: Configuration) -> some View {
    let shape = RoundedRectangle(cornerRadius: Space.md, style: .continuous)

    configuration.label
      .foregroundStyle(here ? Palette.accent : hovered ? Palette.text : Palette.muted)
      .background {
        if here {
          shape.fill(Palette.accent.opacity(0.14)).matchedGeometryEffect(id: "here", in: lit)
        } else {
          shape.fill(Palette.text.opacity(hovered || configuration.isPressed ? 0.06 : 0))
        }
      }
      .contentShape(.rect(cornerRadius: Space.md, style: .continuous))
      .onHover { hovered = $0 }
      .animation(DeskMotion.hover, value: hovered)
  }
}

private struct SettingsButton: View {
  @Environment(AppModel.self) private var app
  let lit: Namespace.ID

  var body: some View {
    let open = app.path.last == .settings

    Button {
      if open { app.path.removeLast() } else { app.showSettings() }
    } label: {
      Image(systemName: "gearshape").font(.system(size: 17)).frame(width: 44, height: 44)
    }
    .buttonStyle(RailTileStyle(here: open, lit: lit))
    .help("Settings")
    .accessibilityLabel("Settings")
    .accessibilityAddTraits(open ? .isSelected : [])
  }
}

private struct SidebarToggleTile: View {
  let folded: Bool

  var body: some View {
    let title = folded ? "Show Sidebar" : "Hide Sidebar"

    Button {
      Keyboard.shared.toggleSidebar()
    } label: {
      Image(systemName: "sidebar.left").font(.system(size: 17)).frame(width: 36, height: 36)
    }
    .buttonStyle(QuietButtonStyle(selected: folded))
    .help(title)
    .accessibilityLabel(title)
  }
}

private struct RailCount: View {
  let count: Int

  var body: some View {
    Text(count > 99 ? "99+" : "\(count)")
      .font(.system(size: 10, weight: .semibold).monospacedDigit())
      .contentTransition(.numericText(value: Double(count)))
      .animation(DeskMotion.enter, value: count)
      .foregroundStyle(Palette.onAccent)
      .padding(.horizontal, Space.xxs)
      .frame(minWidth: 16, minHeight: 16)
      .background(Palette.accent, in: .rect(cornerRadius: 6))
      .accessibilityHidden(true)
  }
}
