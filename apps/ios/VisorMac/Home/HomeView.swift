import SwiftUI
import VisorKit

struct HomeView: View {
  @Environment(AppModel.self) private var app
  @State private var edits = HomeEdits()
  @State private var customizing = Self.customizingAtLaunch
  @State private var usageShown = Self.usageAtLaunch
  @State private var reorder = Reorder()
  @State private var composer: CGFloat = 0
  @State private var inspected: ContainerItem?
  @Environment(\.undoManager) private var undo

  var body: some View {
    if usageShown {
      UsagePage()
        .toolbar {
          ToolbarItem(placement: .navigation) {
            Button("Home", systemImage: "chevron.left") { usageShown = false }
              .buttonStyle(ToolbarButtonStyle(iconOnly: true))
              .help("Back to Home (Esc)")
          }
          .sharedBackgroundVisibility(.hidden)
        }
        .onExitCommand { usageShown = false }
    } else {
      Group {
        if customizing { HomeEditor(edits: edits) } else { overview }
      }
      .pageTitle(customizing ? "Customize Home" : "Home", subtitle: customizing ? editCount : nil)
      .toolbar {
        if customizing { editorTools } else { homeTools }
      }
      .followsHomeSources()
    }
  }

  private var editCount: String { "\(edits.cards(app).count) of \(HomeGrid.most) cards" }

  private var overview: some View {
    let cards = edits.cards(app)
    let shown = HomeGrid.arranged(cards, as: reorder.arranged(cards, id: \.id).map(\.id))

    return GeometryReader { pane in
      VStack(spacing: 0) {
        ScrollView {
          page(cards, shown: shown, width: HomeGridLayout.width(in: pane.size.width))
            .frame(width: HomeGridLayout.width(in: pane.size.width))
            .padding(.top, Self.top)
            .padding(.bottom, Self.bottom)
            .frame(maxWidth: .infinity, minHeight: pane.size.height - composer - Self.foot + Self.centring)
        }
        .fadesAtFoot()

        NewChatComposer(docked: true)
          .onGeometryChange(for: CGFloat.self) {
            $0.size.height.rounded()
          } action: {
            composer = $0
          }
          .padding(.horizontal, ReadingColumn.side)
          .padding(.bottom, Self.foot)
      }
    }
    .environment(\.inspectedContainer, $inspected)
    .containerInspector($inspected)
    .pinnedBar(.top, inset: false) { ConnectionBanner(trouble: app.live.status.trouble) { app.live.reconnect() } }
    .animation(DeskMotion.enter, value: app.live.status.trouble == nil)
  }

  private static let top = Space.xl
  private static let bottom = Space.xxxl
  private static let centring = Space.xxxl
  private static let foot = Space.md
  // oxlint-disable-next-line visor/comments -- SF's line box leaves room under the text
  /// Less the room SF's line box leaves under the summary.
  private static let gap: CGFloat = 40
  private static let mark: CGFloat = 128

  // oxlint-disable-next-line visor/comments -- JetBrains Mono line box is taller than the web's
  /// JetBrains Mono's line box runs taller than the desktop's, so its gaps are the desktop's less the difference.
  private func page(_ cards: [HomeCard], shown: [HomeCard], width: CGFloat) -> some View {
    VStack(spacing: Self.gap) {
      HomeGreeting(
        gaps: HomeGreetingGaps(
          title: 12, lines: 14, font: .system(size: 15.5), size: 36, weight: .ultraLight)
      ) {
        MascotHero(eye: app.homeEye, perked: !app.live.needs.rows.isEmpty, covered: !app.path.isEmpty, size: Self.mark)
      } summary: {
        summary
      }

      if let problem = app.live.problem {
        Label(problem, systemImage: "exclamationmark.triangle")
          .foregroundStyle(Palette.yellow)
          .padding(Space.md)
          .frame(maxWidth: .infinity, alignment: .leading)
          .panel(radius: Space.rowRadius)
      }

      HomeGridLayout(boxes: shown.compactMap(\.box)) {
        ForEach(shown) { card in
          HomeCardView(card: card)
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

  @ToolbarContentBuilder private var homeTools: some ToolbarContent {
    ToolbarSpacer(.flexible)

    ToolbarItem(placement: .primaryAction) {
      Button("Customize", systemImage: "square.grid.2x2") { customizing = true }.buttonStyle(ToolbarButtonStyle())
    }
    .sharedBackgroundVisibility(.hidden)

    if let percent = app.catalog.defaultUsage?.primary?.percentage {
      ToolbarSpacer(.fixed)

      ToolbarItem(placement: .primaryAction) {
        HomeUsageRing(percent: percent) { usageShown = true }
      }
      .sharedBackgroundVisibility(.hidden)
    }
  }

  @ToolbarContentBuilder private var editorTools: some ToolbarContent {
    ToolbarSpacer(.flexible)

    ToolbarItem(placement: .primaryAction) {
      Button("Reset") { edits.save(nil, in: app) }.buttonStyle(ToolbarButtonStyle()).help("Put back the default cards")
    }
    .sharedBackgroundVisibility(.hidden)

    ToolbarSpacer(.fixed)

    ToolbarItem(placement: .primaryAction) {
      Button("Done") { customizing = false }.buttonStyle(ToolbarButtonStyle(prominent: true))
        .keyboardShortcut(.cancelAction)
    }
    .sharedBackgroundVisibility(.hidden)
  }

  #if DEBUG
    // oxlint-disable-next-line visor/comments -- launch argument read by the screenshot capture scripts
    /// For screenshots: `-customizeHome YES` opens Home in Customize.
    private static var customizingAtLaunch: Bool { UserDefaults.standard.bool(forKey: "customizeHome") }
    // oxlint-disable-next-line visor/comments -- launch argument read by the screenshot capture scripts
    /// For screenshots: `-openUsage YES` opens the Usage page.
    private static var usageAtLaunch: Bool { UserDefaults.standard.bool(forKey: "openUsage") }
  #else
    private static let customizingAtLaunch = false
    private static let usageAtLaunch = false
  #endif
}
