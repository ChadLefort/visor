import SwiftUI
import VisorKit

struct SitesView: View {
  @Environment(AppModel.self) private var app
  @State private var clearing = false
  @State private var retrying = false

  var body: some View {
    CardList {
      if app.sites.read.loading {
        SitesGhost()
      } else {
        if app.sites.read.value == nil { unreachable }

        if !app.sites.running.isEmpty {
          Text("Running now").cardTitle()

          SwipeCard { ForEach(app.sites.running) { SiteLink(site: $0, running: true) } }
        }

        if !app.sites.stopped.isEmpty { recent }
      }
    }
    .pageTitle("Browser")
    .overlay {
      if app.sites.read.value != nil, app.sites.running.isEmpty, app.sites.stopped.isEmpty {
        let title = app.shownInstance.map { "No sites running on \($0.name)" } ?? "No sites running"

        MascotEmptyState(
          title: title, message: "Dev servers Visor finds on its computer show here.",
          primary: .init(label: "New page", symbol: "plus") { app.openNewPage() })
      }
    }
    .task { await app.sites.load(app.queries) }
    .ringRefreshable { await app.sites.refresh(app.queries) }
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        Button("New page", systemImage: "plus") { app.openNewPage() }.tint(Palette.text)
      }
    }
  }

  private var unreachable: some View {
    let problem = app.sites.read.problem ?? "Couldn't reach Visor."

    return SwipeCard {
      Button {
        Task {
          retrying = true
          await app.sites.refresh(app.queries)
          retrying = false
        }
      } label: {
        HStack {
          Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.muted).lineLimit(3)
          Spacer()

          if retrying { MascotDashes(color: Palette.accent) } else { Text("Retry").foregroundStyle(Palette.accent) }
        }
        .font(.subheadline)
      }
      .buttonStyle(CardRowStyle())
      .disabled(retrying)
      .accessibilityLabel(retrying ? "\(problem) Retrying" : "\(problem) Retry")
    }
  }

  @ViewBuilder
  private var recent: some View {
    let removable = app.sites.removable

    HStack {
      Text("Recently open")
      Spacer()

      if app.sites.stopped.contains(where: { removable.contains($0.id) }) {
        Button("Clear") { clearing = true }
          .buttonStyle(.borderless)
          .foregroundStyle(Palette.accent)
          .confirmationDialog("Clear the sites opened lately?", isPresented: $clearing, titleVisibility: .visible) {
            Button("Clear", role: .destructive) { app.sites.forget() }
          } message: {
            Text("Sites a conversation started still show while Visor lists them.")
          }
      }
    }
    .cardTitle()

    SwipeCard {
      ForEach(app.sites.stopped) { site in
        SiteLink(site: site, running: false)
          .iconSwipeActions {
            if removable.contains(site.id) {
              Button("Remove", systemImage: "trash") { app.sites.forget(site) }.swipe(.destroy)
            }
          }
      }
    }
  }
}

private struct SiteLink: View {
  let site: Site
  let running: Bool

  var body: some View {
    if site.address == nil {
      SiteRow(site: site, running: running).opacity(0.6).cardRowSurface()
    } else {
      NavigationLink(value: Route.site(site)) {
        HStack {
          SiteRow(site: site, running: running)
          Spacer()
          RowChevron()
        }
      }
      .buttonStyle(CardRowStyle())
      .contextMenu { SiteActions(site: site) }
    }
  }
}

struct SiteActions: View {
  @Environment(AppModel.self) private var app
  let site: Site

  var body: some View {
    let other: SiteLayout = SiteLayout.remembered == .desktop ? .phone : .desktop

    NewPaneButton(routes: [.sites, .site(site)])

    Button("Open as \(other.title)", systemImage: other.symbol) { app.path.append(.site(site, other)) }

    if let address = site.address {
      Button("Copy address", systemImage: "doc.on.doc") { UIPasteboard.general.url = site.shareable(address) }
    }
  }
}
