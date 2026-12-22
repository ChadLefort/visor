import SwiftUI
import VisorKit

struct BrowserStartPage: View {
  static let space = "browser start"

  @Environment(AppModel.self) private var app
  @Environment(Keyboard.self) private var keyboard
  let tab: BrowserTab

  private var start: BrowserStart { tab.start }

  var body: some View {
    let choices = NewTabChoices.shared
    let read = app.sites.read
    let page = NewTabPage(
      .init(
        sections: choices.sections(app), favorites: choices.favorites(app),
        sites: read.value?.sites ?? (read.problem == nil ? nil : []), recents: start.recents, query: start.query))
    let entered = NewTabReturn(start.query, first: page.first, engine: app.dashboard?.searchEngine ?? .saved(nil))

    GeometryReader { room in
      let beside = room.size.width >= 800
      let margin = beside ? Space.xxl : Space.md

      ScrollViewReader { scroll in
        ScrollView {
          let layout =
            beside
            ? AnyLayout(HStackLayout(alignment: .top, spacing: Space.xxl))
            : AnyLayout(VStackLayout(spacing: Space.xl))

          layout {
            if start.customizing, !beside { NewTabCustomize(start: start) }

            content(page, entered, noServers: page.noServers && read.value != nil)

            if start.customizing, beside { NewTabCustomize(start: start).frame(width: 340) }
          }
          .padding(.horizontal, margin)
          .padding(.top, beside ? 40 : Space.lg)
          .padding(.bottom, 56)
          .coordinateSpace(.named(Self.space))
          .frame(maxWidth: .infinity)
        }
        .scrollEdgeFades()
        .onChange(of: start.cursor) { _, stop in
          if let stop { scroll.scrollTo(stop) }
        }
      }
    }
    .background { StartKeys(start: start, stops: stops(page), open: open) }
    .background(Palette.bg)
    .background {
      Button("Go to address") { start.focusField() }.shortcut("app.address", in: keyboard.preferences.keys).hidden()
    }
    .onAppear {
      start.readRecents()

      if tab.awaitsAddress { start.focusField() }
    }
    .task(id: app.client?.server.origin) { await app.sites.load(app.queries) }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("New tab")
  }

  private func content(_ page: NewTabPage, _ entered: NewTabReturn?, noServers: Bool) -> some View {
    VStack(alignment: .leading, spacing: 36) {
      StartField(start: start, says: entered?.says) {
        if let entered { open(entered.url.absoluteString) }
      }

      ForEach(page.groups) { StartGroupView(group: $0, start: start, open: open) }

      if noServers {
        Text("No servers are running. Start a ticket's servers and they show up here.")
          .font(.system(size: 14))
          .foregroundStyle(Palette.dim)
          .frame(maxWidth: .infinity)
          .multilineTextAlignment(.center)
      }
    }
    .frame(maxWidth: 860)
  }

  private func stops(_ page: NewTabPage) -> [StartStop] {
    page.groups.flatMap { group in
      (group.dashboard.map { [StartStop(section: group.id, url: $0)] } ?? [])
        + group.pages.map { StartStop(section: group.id, url: $0.url) }
    }
  }

  private func open(_ address: String) {
    guard let url = URL(string: address) else { return }

    tab.open(url)
    start.opened()
    tab.hosts.whenShown { [hosts = tab.hosts] window in
      DispatchQueue.main.async { BrowserFocus.follow(hosts, in: window) }
    }
  }
}
