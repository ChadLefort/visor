import SwiftUI
import VisorKit

struct HomeView: View {
  @Environment(AppModel.self) private var app
  @State private var edits = HomeEdits()
  @State private var customizing = false
  @State private var reorder = Reorder()
  @State private var composer: CGFloat = 0
  @State private var scene = HomeScene()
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
    let shown = HomeGrid.arranged(cards, as: reorder.arranged(cards, id: \.id).map(\.id))

    return GeometryReader { pane in
      let width = HomeGridLayout.width(in: pane.size.width)
      let eye = eyeSize(over: shown, in: pane.size, width: width)

      VStack(spacing: 0) {
        ScrollView {
          page(cards, shown: shown, width: width, eye: eye)
            .frame(width: width)
            .padding(.top, Self.top)
            .padding(.bottom, Self.bottom)
            .frame(maxWidth: .infinity, minHeight: pane.size.height - composer - Self.foot)
            .coordinateSpace(.named(HomePlanet.page))
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollEdgeFades()
        .ringRefreshable {
          async let shown: Void = app.refresh()
          async let cards: Void = app.homeSources.load(for: app.homeCards, dashboard: app.dashboard)

          _ = await (shown, cards)
        }
        .overlay(alignment: .topLeading) { leftRing }

        NewChatComposer(docked: true)
          .onGeometryChange(for: CGFloat.self) {
            $0.size.height.rounded()
          } action: {
            composer = $0
          }
          .padding(.horizontal, ReadingColumn.side)
          .padding(.bottom, Self.foot)
          .mounted(at: .cards)
      }
      .background {
        HomePlanet(scene: scene, eye: eye, title: Self.title, insets: pane.safeAreaInsets).mounted(at: .cards)
      }
    }
    .environment(\.inspectedContainer, $inspected)
    .containerInspector($inspected)
    .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: app.live.status.trouble) { app.live.reconnect() } }
    .animation(DeskMotion.enter, value: app.live.status.trouble == nil)
  }

  private static let top = Space.xl
  private static let bottom = Space.xxxl
  private static let foot = Space.md
  // oxlint-disable-next-line visor/comments -- SF's line box leaves room under the text
  /// Less the room SF's line box leaves under the summary.
  private static let gap: CGFloat = 40
  private static let title: CGFloat = 50
  private static let words: CGFloat = 168
  private static let restingComposer: CGFloat = 138

  private func eyeSize(over cards: [HomeCard], in pane: CGSize, width: CGFloat) -> HomeEyeSize {
    let grid = HomeGridLayout(boxes: cards.compactMap(\.box)).height(width)
    let room = pane.height - Self.foot - Self.top - Self.bottom - Self.words - Self.gap - grid

    return HomeEyeSize(room: room - Self.restingComposer, now: room - composer, width: pane.width)
  }

  // oxlint-disable-next-line visor/comments -- JetBrains Mono line box is taller than the web's
  /// JetBrains Mono's line box runs taller than the desktop's, so its gaps are the desktop's less the difference.
  private func page(_ cards: [HomeCard], shown: [HomeCard], width: CGFloat, eye: HomeEyeSize) -> some View {
    VStack(spacing: Self.gap) {
      HomeGreeting(
        gaps: HomeGreetingGaps(
          title: Self.title, lines: 14, font: .system(size: 15.5), size: 38, tracking: 0.02, weight: .ultraLight)
      ) {
        HomeEye(
          eye: app.homeEye, perked: !app.live.needs.rows.isEmpty, covered: !app.path.isEmpty, size: eye.size,
          lift: eye.lift)
      } summary: {
        summary
      }
      .homeGreeting(in: scene)

      if let problem = app.live.problem {
        Label(problem, systemImage: "exclamationmark.triangle")
          .foregroundStyle(Palette.yellow)
          .padding(Space.md)
          .frame(maxWidth: .infinity, alignment: .leading)
          .panel(radius: Space.rowRadius)
      }

      HomeGridLayout(boxes: shown.compactMap(\.box)) {
        ForEach(Array(shown.enumerated()), id: \.element.id) { index, card in
          HomeCardView(card: card)
            .mounted(at: .cards, after: index + 1)
            .reorderItem(card.id, shape: AnyShape(RoundedRectangle(cornerRadius: CardLook.radius, style: .continuous)))
            .itemActions { actions(card, in: cards) }
        }
      }
      .animation(DeskMotion.enter, value: cards)
      .reorderArea(reorder, order: cards.map(\.id), axis: HomeGridLayout.axis(shown.compactMap(\.box), width: width)) {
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
    let needs = app.live.needs.rows.count
    let next = app.homeSources.today?.first { !$0.allDay && $0.start > .now }
    let parts = [
      needs > 0 ? Greeting.needs(needs) : "Nothing needs you.",
      next.map { "Your next meeting is at \($0.startTime)." },
    ]
    .compactMap { $0 }

    let line = Label(
      parts.joined(separator: " "), systemImage: needs > 0 ? NeedKind.approval.symbol : "checkmark.circle"
    )
    .font(.system(size: 15.5))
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
    PageGap(flexible: true)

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
    PageGap(flexible: true)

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
