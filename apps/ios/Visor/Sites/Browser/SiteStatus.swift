import SwiftUI
import VisorKit

struct SiteLoadOverlay: View {
  let browser: SiteBrowser

  var body: some View {
    VStack(spacing: 8) {
      if browser.loading {
        ProgressView(value: browser.progress)
          .progressViewStyle(.linear)
          .tint(Palette.accent)
          .frame(height: 2)
          .accessibilityLabel("Loading")
      }

      if let notice = browser.notice, browser.problem == nil {
        NoticeBanner(notice: notice) { browser.notice = nil }
      }
    }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI rebuilds toolbar menus when SitePage.body updates
// Separate Color.clear view so title updates stay out of SitePage.body and initial onChange always mounts.
struct SiteHistorySync: View {
  @Environment(AppModel.self) private var app
  let browser: SiteBrowser
  let opened: Route

  var body: some View {
    Color.clear
      .comesBack(on: page, openedWith: opened)
      .onChange(of: browser.layout) { _, layout in SiteLayout.remembered = layout }
      .onChange(of: browser.placed ? browser.site : nil, initial: true) { _, site in
        if let site { app.sites.remember(site) }
      }
      .onChange(of: browser.title) { _, title in
        guard let site = browser.site, let title, !title.isEmpty, onItsSite else { return }

        app.sites.remember(site.titled(title))
      }
  }

  private var page: Route? {
    guard let site = browser.site, let address = browser.address else { return nil }

    return Site.typed(site.shareable(address).absoluteString).map { .site($0, browser.layout) }
  }

  private var onItsSite: Bool {
    guard let address = browser.address, let start = browser.start ?? browser.site?.address else { return false }

    return address.host() == start.host() && address.port == start.port
  }
}

private struct NoticeBanner: View {
  let notice: String
  let dismiss: () -> Void

  var body: some View {
    HStack(alignment: .top, spacing: 8) {
      Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Palette.yellow)
      Text(notice).font(.mono(11)).lineLimit(4).frame(maxWidth: .infinity, alignment: .leading)
      Button("Dismiss", systemImage: "xmark", action: dismiss).labelStyle(.iconOnly).hint("Dismiss")
    }
    .padding(10)
    .controlGlass(in: .rect(cornerRadius: 12), interactive: false)
    .padding(.horizontal, 12)
    .accessibilityElement(children: .combine)
    .accessibilityLabel("Page problem: \(notice)")
  }
}

struct SiteStart: View {
  @Environment(AppModel.self) private var app
  let browser: SiteBrowser

  var body: some View {
    CardList {
      if app.sites.read.loading {
        SitesGhost()
      } else {
        if !app.sites.running.isEmpty {
          Text("Running now").cardTitle()

          SwipeCard { rows(app.sites.running, running: true) }
        }

        if !app.sites.stopped.isEmpty {
          Text("Recently open").cardTitle()

          SwipeCard { rows(app.sites.stopped, running: false) }
        }
      }
    }
    .task { await app.sites.load(app.queries) }
  }

  private func rows(_ sites: [Site], running: Bool) -> some View {
    ForEach(sites) { site in
      Button {
        if let address = site.address { browser.open(address) }
      } label: {
        SiteRow(site: site, running: running)
      }
      .buttonStyle(CardRowStyle())
      .disabled(site.address == nil)
    }
  }
}
