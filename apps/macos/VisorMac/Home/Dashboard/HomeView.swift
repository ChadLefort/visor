import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI runs a view's whole body again when a value it reads changes
/// Read only by the parts of Home that move with the message box, so resizing it leaves the cards alone.
@Observable
private final class HomeComposerRoom {
  var composer = HomeSizes.restingComposer
}

private struct RaisedEye: View {
  let room: HomeComposerRoom
  let sizes: HomeSizes
  let perked: Bool
  @Environment(AppModel.self) private var app

  var body: some View {
    HomeEye(
      eye: app.homeEye, perked: perked, covered: !app.path.isEmpty, size: sizes.eye,
      lift: sizes.lift(over: room.composer))
  }
}

private struct HomePageRoom: ViewModifier {
  let room: HomeComposerRoom
  let width: CGFloat
  let pane: CGFloat

  func body(content: Content) -> some View {
    content.homePage(width: width, height: pane - room.composer - HomeSizes.foot)
  }
}

struct HomeView: View {
  @Environment(AppModel.self) private var app
  @State private var edits = HomeEdits()
  @State private var customizing = false
  @State private var reorder = Reorder()
  @State private var room = HomeComposerRoom()
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var inspected: ContainerItem?
  @Environment(\.undoManager) private var undo

  var body: some View {
    Group {
      if customizing { HomeEditor(edits: edits) } else { overview }
    }
    .pageTitle(customizing ? "Customize Home" : "Home", subtitle: customizing ? editCount : nil)
    .pageTools {
      if customizing { editorTools } else { homeTools }
    }
    .followsHomeSources()
  }

  private var editCount: String { "\(edits.cards(app).count) of \(HomeGrid.most) cards" }

  private var overview: some View {
    let cards = edits.cards(app)
    let order = HomeGrid.shown(cards, off: app.viewsOff).map(\.id)
    let shown = HomeGrid.shown(HomeGrid.arranged(cards, as: reorder.arranged(order, id: \.self)), off: app.viewsOff)

    return GeometryReader { pane in
      let width = HomeGridLayout.width(in: pane.size.width)
      let sizes = HomeSizes(
        shown.compactMap(\.box), in: pane.size, width: width,
        summary: app.homeSources.weather == nil ? 1 : 2)

      VStack(spacing: 0) {
        ScrollView {
          page(cards, shown: shown, order: order, width: width, sizes: sizes)
            .modifier(HomePageRoom(room: room, width: width, pane: pane.size.height))
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollEdgeFades()
        .ringRefreshable { await app.refresh() }
        .overlay(alignment: .topLeading) { leftRing }

        HomeComposer { room.composer = $0 }
      }
    }
    .environment(\.inspectedContainer, $inspected)
    .containerInspector($inspected)
    .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: app.live.status.trouble) { app.live.reconnect() } }
    .animation(DeskMotion.enter, value: app.live.status.trouble == nil)
  }

  private func page(
    _ cards: [HomeCard], shown: [HomeCard], order: [String], width: CGFloat, sizes: HomeSizes
  )
    -> some View
  {
    VStack(spacing: HomeSizes.gap) {
      HomeGreeting(gaps: sizes.greeting) {
        RaisedEye(room: room, sizes: sizes, perked: !app.live.needs.rows.isEmpty)
      } summary: {
        summary
      }
      .zIndex(app.start.flying ? 1 : 0)
      .onChange(of: sizes.eye, initial: true) { UserDefaults.standard.set(sizes.eye, forKey: HomeSizes.lastEye) }

      ForEach(app.homeProblems, id: \.self) { problem in
        Label(problem, systemImage: "exclamationmark.triangle")
          .foregroundStyle(Palette.yellow)
          .padding(Space.md)
          .frame(maxWidth: .infinity, alignment: .leading)
          .panel(radius: Space.rowRadius)
      }

      HomeGridLayout(boxes: shown.compactMap(\.box), row: sizes.row) {
        ForEach(Array(shown.enumerated()), id: \.element.id) { index, card in
          HomeCardView(card: card)
            .mounted(at: .cards, after: index + 1)
            .reorderItem(card.id, shape: AnyShape(RoundedRectangle(cornerRadius: CardLook.radius, style: .continuous)))
            .itemActions { actions(card, in: cards) }
        }
      }
      .animation(DeskMotion.enter, value: cards)
      .reorderArea(reorder, order: order, axis: HomeGridLayout.axis(shown.compactMap(\.box), width: width)) {
        order in
        save(HomeGrid.arranged(cards, as: order), "Move Card")
      }
    }
  }

  @ViewBuilder private func actions(_ card: HomeCard, in cards: [HomeCard]) -> some View {
    if let place = card.kind.place {
      Button("Open \(place.title)", systemImage: "arrow.up.forward.app") { app.show([place.route]) }
    }

    Button("Customize Home", systemImage: "square.grid.2x2") { customizing = true }
    Divider()
    Button("Remove from Home", systemImage: "minus.circle", role: .destructive) {
      save(HomeGrid.remove(cards, id: card.id), "Remove Card")
    }
  }

  private func save(_ next: [HomeCard], _ name: String) { edits.change(next, name, in: app, undo: undo) }

  @ViewBuilder private var summary: some View {
    HomeWeatherLine(font: HomeSizes.summary)

    let needs = app.live.needs.rows.count
    let next = app.homeSources.today(app.dashboard, live: app.live).events.first { !$0.allDay && $0.start > .now }
    let parts = [
      needs > 0 ? Greeting.needs(needs) : "Nothing needs you.",
      next.map { "Your next meeting is at \($0.startTime)." },
    ]
    .compactMap { $0 }

    let line = Label(
      parts.joined(separator: " "), systemImage: needs > 0 ? NeedKind.approval.symbol : "checkmark.circle"
    )
    .font(HomeSizes.summary)
    .foregroundStyle(Palette.muted)
    .labelStyle(TintedIconLabel(tint: needs > 0 ? Palette.yellow : Palette.accent))

    if app.live.needsLoaded { line } else { line.ghost() }
  }

  private var corner: HomeUsageCorner { app.homeSources.usageCorner(app.dashboard) }

  @ViewBuilder private var leftRing: some View {
    if corner == .topLeft {
      ring.buttonStyle(HomeCornerButtonStyle())
        .padding(.top, Space.belowToolbar)
        .padding(.leading, Space.sm)
    }
  }

  @PageToolsBuilder private var homeTools: some PageTools {
    PageGap()

    PageTool {
      Button("Customize Home", systemImage: "pencil") { customizing = true }
        .buttonStyle(ToolbarButtonStyle(iconOnly: true))
        .hint("Customize Home")
    }

    if corner == .topRight {
      PageTool { ring.buttonStyle(ToolbarButtonStyle(iconOnly: true)) }
    }
  }

  private var ring: some View {
    HomeUsageRing(tightest: HomeUsageLimit.tightest(app).first) { provider in
      UsageSpot.shared.open(provider)
      app.show(Place.usage.path)
    }
  }

  @PageToolsBuilder private var editorTools: some PageTools {
    PageGap()

    PageTool {
      Button("Reset") { edits.reset(in: app, undo: undo) }.buttonStyle(ToolbarButtonStyle())
        .help("Put back the default cards and usage ring")
    }

    PageTool {
      Button("Done") { customizing = false }.buttonStyle(ToolbarButtonStyle(prominent: true))
        .keyboardShortcut(.cancelAction)
    }
  }
}
