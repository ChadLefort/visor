import SwiftUI
import VisorKit

/// The Browser place: an address to open any site, the dev servers Visor finds running, each with the
/// conversation it belongs to, then the ones opened lately that aren't running now.
struct SitesView: View {
  @Environment(AppModel.self) private var app
  @State private var typed = ""
  @State private var unreadable = false

  var body: some View {
    List {
      Section {
        TextField("Address", text: $typed)
          .keyboardType(.URL)
          .textContentType(.URL)
          .textInputAutocapitalization(.never)
          .autocorrectionDisabled()
          .submitLabel(.go)
          .onSubmit(openTyped)
      } footer: {
        if unreadable { Text("That isn't a web address.").foregroundStyle(Palette.red) }
      }
      .listRowBackground(Palette.panel)

      if !app.sites.running.isEmpty {
        Section("Running now") {
          ForEach(app.sites.running) { SiteLink(site: $0, running: true) }
        }
        .listRowBackground(Palette.panel)
      }

      if !app.sites.stopped.isEmpty {
        Section("Recently open") {
          ForEach(app.sites.stopped) { SiteLink(site: $0, running: false) }
        }
        .listRowBackground(Palette.panel)
      }
    }
    .listScreen()
    .navigationTitle("Browser")
    .toolbarTitleDisplayMode(.large)
    .overlay {
      if app.sites.read.value?.sites.isEmpty == true, app.sites.recents.isEmpty {
        ContentUnavailableView(
          "No sites running", systemImage: "globe",
          description: Text(
            "Dev servers Visor finds on its computer show here. Type an address to open any other site."))
      } else {
        ResourceStatus(resource: app.sites.read, failure: "Can't read the sites")
      }
    }
    .task { await app.sites.load(app.client) }
    .refreshable { await app.sites.load(app.client) }
    .paletteButton()
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        Button("New page", systemImage: "plus") { app.openNewPage() }.tint(Palette.text)
      }
    }
  }

  private func openTyped() {
    guard let site = Site.typed(typed) else {
      unreadable = true

      return
    }

    unreadable = false
    typed = ""
    app.path.append(.site(site, .phone))
  }
}

/// A site's row: one that runs opens, and one Visor says stopped shows dimmed.
private struct SiteLink: View {
  let site: Site
  let running: Bool

  var body: some View {
    if site.address == nil {
      SiteRow(site: site, running: running).opacity(0.6)
    } else {
      NavigationLink(value: Route.site(site, .phone)) { SiteRow(site: site, running: running) }
        .contextMenu { SiteActions(site: site) }
    }
  }
}

/// A site as the lists show it: whether it runs, its title, and its conversation and own address.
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
        Text("Stopped").font(.caption).foregroundStyle(Palette.dim)
      }
    }
  }

  private var detail: String {
    let local = URL(string: site.localUrl).map { ($0.host() ?? "") + ($0.port.map { ":\($0)" } ?? "") }

    return [site.owner?.label, local ?? site.localUrl].compactMap(\.self).joined(separator: " · ")
  }
}

/// What holding a site offers: its desktop layout, and its address through Visor.
struct SiteActions: View {
  @Environment(AppModel.self) private var app
  let site: Site

  var body: some View {
    Button("Open as Desktop", systemImage: "desktopcomputer") { app.path.append(.site(site, .desktop)) }

    if let address = site.address {
      Button("Copy address", systemImage: "doc.on.doc") { UIPasteboard.general.url = address }
    }
  }
}
