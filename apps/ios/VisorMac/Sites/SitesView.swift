import AppKit
import SwiftUI
import VisorKit

struct SitesView: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    SiteGroups(newPage: app.openNewPage) { app.path.append(.site($0)) }
      .pageTitle("Browser", subtitle: subtitle)
  }

  private var subtitle: String {
    guard app.sites.read.value != nil else { return "Sites Visor finds running" }

    let running = app.sites.running.count

    return running == 1 ? "1 site running" : "\(running) sites running"
  }
}

struct SiteGroups: View {
  @Environment(AppModel.self) private var app
  var newPage: (() -> Void)?
  let open: (Site) -> Void
  @State private var clearing = false
  @State private var picked: Site.ID?
  @State private var width: CGFloat = 0

  var body: some View {
    List(selection: $picked) {
      header.cardPageRow().padding(.bottom, DesktopPage.gap)

      if app.sites.read.loading {
        Section {
          SiteHeading(symbol: "dot.radiowaves.left.and.right", title: "Running now").ghost().siteHeading()

          ForEach(Array(GhostSamples.sites.enumerated()), id: \.offset) { index, site in
            SiteListRow(site: site, running: true).ghostRow(index, label: "Loading sites").siteRowInsets()
          }

          CardEnd()
        }
      } else {
        if app.sites.read.value == nil {
          Label(app.sites.read.problem ?? "Couldn't reach Visor.", systemImage: "exclamationmark.triangle")
            .font(.system(size: 13))
            .foregroundStyle(Palette.muted)
            .listRowSeparator(.hidden)
        }

        if !app.sites.running.isEmpty {
          Section {
            SiteHeading(
              symbol: "dot.radiowaves.left.and.right", title: "Running now", note: "\(app.sites.running.count)"
            )
            .siteHeading()
            ForEach(app.sites.running) { SiteLink(site: $0, running: true, chosen: picked == $0.id, open: open) }
            CardEnd()
          }
        }

        if !app.sites.stopped.isEmpty { recent }
      }
    }
    .cardList()
    .scrollIndicators(.never)
    .contentMargins(.bottom, DesktopPage.bottom, for: .scrollContent)
    // oxlint-disable-next-line visor/comments -- SwiftUI inset List keeps 8 pt over its first row
    // The inset List already keeps 8 pt over its first row.
    .safeAreaPadding(.top, DesktopPage.top - Space.xs)
    .safeAreaPadding(.horizontal, DesktopPage.margin(in: width, width: DesktopLayout.shared.page))
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      width = $0
    }
    .focusSection()
    .onKeyPress(.return) {
      guard let site = (app.sites.running + app.sites.stopped).first(where: { $0.id == picked }), site.address != nil
      else { return .ignored }

      open(site)

      return .handled
    }
    .overlay {
      if app.sites.read.value != nil, app.sites.running.isEmpty, app.sites.stopped.isEmpty {
        let title = app.shownInstance.map { "No sites running on \($0.name)" } ?? "No sites running"

        MascotEmptyState(
          title: title, message: "Dev servers Visor finds on its computer show here.",
          primary: newPage.map { .init(label: "New page", symbol: "plus", run: $0) })
      }
    }
    .task { await app.sites.load(app.client) }
  }

  private var header: some View {
    PlaceHeader(mark: Image(systemName: "globe"), title: "Browser") {
      EmptyView()
    } actions: {
      RefreshButton { await app.sites.load(app.client) }

      if let newPage {
        Button("New page", systemImage: "plus", action: newPage)
          .buttonStyle(ToolbarButtonStyle(prominent: true))
          .keyboardShortcut("t", modifiers: .command)
      }
    }
  }

  @ViewBuilder
  private var recent: some View {
    let removable = app.sites.removable

    Section {
      HStack {
        SiteHeading(symbol: "clock.arrow.circlepath", title: "Recently open", note: "\(app.sites.stopped.count)")
        Spacer()

        if app.sites.stopped.contains(where: { removable.contains($0.id) }) {
          Button("Clear") { clearing = true }
            .buttonStyle(.plain)
            .foregroundStyle(Palette.accent)
            .confirmationDialog("Clear the sites opened lately?", isPresented: $clearing) {
              Button("Clear", role: .destructive) { app.sites.forget() }
            } message: {
              Text("Sites a conversation started still show while Visor lists them.")
            }
        }
      }
      .siteHeading()

      ForEach(app.sites.stopped) { site in
        SiteLink(
          site: site, running: false, removable: removable.contains(site.id), chosen: picked == site.id, open: open)
      }

      CardEnd()
    }
  }
}

private struct SiteLink: View {
  @Environment(AppModel.self) private var app
  let site: Site
  let running: Bool
  var removable = false
  var chosen = false
  let open: (Site) -> Void

  var body: some View {
    if site.address == nil {
      SiteListRow(site: site, running: running).siteRowInsets().selectionDisabled()
    } else {
      SiteListRow(site: site, running: running)
        .siteRowInsets(chosen: chosen)
        .contentShape(.rect)
        .onTapGesture { open(site) }
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(.default) { open(site) }
        .itemActions {
          Button("Open", systemImage: "globe") { open(site) }
          SiteActions(site: site)

          if removable {
            Divider()
            Button("Remove", systemImage: "trash", role: .destructive) { app.sites.forget(site) }
          }
        } preview: {
          SitePreview(site: site, running: running)
        }
        .tag(site.id)
    }
  }
}

extension View {
  fileprivate func siteRowInsets(chosen: Bool = false) -> some View {
    cardRowSurface().pageCardRow(chosen: chosen)
  }

  fileprivate func siteHeading() -> some View {
    cardHeading().accessibilityAddTraits(.isHeader)
  }
}

private struct SiteHeading: View {
  let symbol: String
  let title: String
  var note: String?

  var body: some View {
    HStack(spacing: Space.xs) {
      Image(systemName: symbol).font(.system(size: 13)).foregroundStyle(Palette.muted)
      Text(title).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)

      if let note { CountBubble(note: note) }
    }
  }
}

private struct SiteListRow: View {
  private static let dot: CGFloat = 8
  static let textInset = Space.rowX + dot + Space.rowGap

  let site: Site
  let running: Bool

  var body: some View {
    HStack(spacing: Space.rowGap) {
      Circle().fill(running ? Palette.green : Palette.dim).frame(width: 7, height: 7).frame(width: Self.dot)

      VStack(alignment: .leading, spacing: Space.xxs + 1) {
        Text(site.shownTitle).font(.system(size: 16, weight: .medium)).foregroundStyle(Palette.text)
        Text(site.rowDetail).font(.mono(12)).foregroundStyle(Palette.dim)
      }
      .lineLimit(1)

      Spacer(minLength: Space.xs)

      if site.address == nil {
        Text(running ? "Can't open on \(ThisDevice.name)" : "Stopped").font(.system(size: 12))
          .foregroundStyle(Palette.dim)
      } else {
        Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
      }
    }
    .opacity(site.address == nil ? 0.6 : 1)
  }
}

private struct SitePreview: View {
  let site: Site
  let running: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.xs) {
        Circle().fill(running ? Palette.green : Palette.dim).frame(width: 7, height: 7)
        Text(running ? "Running" : "Stopped").font(.system(size: 12)).foregroundStyle(Palette.muted)
      }

      Text(site.shownTitle).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)
      Text(site.rowDetail).font(.mono(12)).foregroundStyle(Palette.muted)

      if let address = site.address {
        Text(address.absoluteString).font(.mono(11)).foregroundStyle(Palette.dim).lineLimit(2)
          .truncationMode(.middle)
      }
    }
    .accessibilityElement(children: .combine)
  }
}

struct SiteActions: View {
  let site: Site

  var body: some View {
    if let address = site.address {
      Button("Copy address", systemImage: "doc.on.doc") { Clipboard.copy(site.shareable(address)) }
      Button("Open in your browser", systemImage: "safari") { NSWorkspace.shared.open(address) }
    }
  }
}
