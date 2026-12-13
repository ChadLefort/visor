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
    .task { await app.sites.load(app.client) }
    .mascotRefreshable { await app.sites.load(app.client) }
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
          await app.sites.load(app.client)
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

struct SitesGhost: View {
  var body: some View {
    Text("Running now").ghost().cardTitle()

    SwipeCard {
      ForEach(Array(GhostSamples.sites.enumerated()), id: \.offset) { index, site in
        SiteRow(site: site, running: true).ghostRow(index, label: "Loading sites").cardRowSurface()
      }
    }
  }
}

struct SiteRow: View {
  let site: Site
  let running: Bool

  var body: some View {
    HStack(spacing: 10) {
      Circle().fill(running ? Palette.green : Palette.dim).frame(width: 8, height: 8)

      VStack(alignment: .leading, spacing: 2) {
        Text(site.shownTitle).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(1)
        Text(detail).font(.mono(11)).foregroundStyle(Palette.muted).lineLimit(1)
      }

      if site.address == nil {
        Spacer()
        Text(running ? "Can't open on iPhone" : "Stopped").font(.caption).foregroundStyle(Palette.dim)
      }
    }
  }

  private var detail: String {
    let local = URL(string: site.localUrl)?.hostAndPort

    return [site.owner?.label, local ?? site.localUrl].compactMap(\.self).filter { $0 != site.shownTitle }
      .joined(separator: " · ")
  }
}

struct SiteActions: View {
  @Environment(AppModel.self) private var app
  let site: Site

  var body: some View {
    let other: SiteLayout = SiteLayout.remembered == .desktop ? .phone : .desktop

    Button("Open as \(other.title)", systemImage: other.symbol) { app.path.append(.site(site, other)) }

    if let address = site.address {
      Button("Copy address", systemImage: "doc.on.doc") { UIPasteboard.general.url = site.shareable(address) }
    }
  }
}
