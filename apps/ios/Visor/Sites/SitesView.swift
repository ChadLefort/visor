import SwiftUI
import VisorKit

/// The Browser place: an address to open any site, the dev servers Visor finds running, each with the
/// conversation it belongs to, then the ones opened lately that aren't running now.
struct SitesView: View {
  @Environment(AppModel.self) private var app
  @State private var typed = ""
  @State private var unreadable = false
  @State private var clearing = false
  @State private var retrying = false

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

      if app.sites.read.loading {
        SitesGhost()
      } else {
        if app.sites.read.value == nil { unreachable }

        if !app.sites.running.isEmpty {
          Section("Running now") {
            ForEach(app.sites.running) { SiteLink(site: $0, running: true) }
          }
          .listRowBackground(Palette.panel)
        }

        if !app.sites.stopped.isEmpty { recent }
      }
    }
    .listScreen()
    .navigationTitle("Browser")
    .toolbarTitleDisplayMode(.large)
    .overlay {
      if app.sites.read.value != nil, app.sites.running.isEmpty, app.sites.stopped.isEmpty {
        ContentUnavailableView(
          "No sites running", systemImage: "globe",
          description: Text(
            "Dev servers Visor finds on its computer show here. Type an address to open any other site."))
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

  // Without an answer only the sites opened lately show, never one known as an API or another Visor.
  private var unreachable: some View {
    let problem = app.sites.read.problem ?? "Couldn't reach Visor."

    return Section {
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

          if retrying { ProgressView() } else { Text("Retry").foregroundStyle(Palette.accent) }
        }
        .font(.subheadline)
      }
      .disabled(retrying)
      .accessibilityLabel(retrying ? "\(problem) Retrying" : "\(problem) Retry")
    }
    .listRowBackground(Palette.panel)
  }

  private var recent: some View {
    let removable = app.sites.removable

    return Section {
      ForEach(app.sites.stopped) { site in
        SiteLink(site: site, running: false)
          .swipeActions {
            if removable.contains(site.id) {
              Button("Remove", systemImage: "trash", role: .destructive) { app.sites.forget(site) }.tint(Palette.red)
            }
          }
      }
    } header: {
      HStack {
        Text("Recently open")
        Spacer()

        if app.sites.stopped.contains(where: { removable.contains($0.id) }) {
          Button("Clear") { clearing = true }
            .buttonStyle(.borderless)
            .tint(Palette.accent)
            .confirmationDialog("Clear the sites opened lately?", isPresented: $clearing, titleVisibility: .visible) {
              Button("Clear", role: .destructive) { app.sites.forget() }
            } message: {
              Text("Sites a conversation started still show while Visor lists them.")
            }
        }
      }
    }
    .listRowBackground(Palette.panel)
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

/// The list on its way: a section shaped like the sites', at their rows' height.
struct SitesGhost: View {
  var body: some View {
    Section {
      ForEach(Array(GhostSamples.sites.enumerated()), id: \.offset) { index, site in
        SiteRow(site: site, running: true).ghostRow(index, label: "Loading sites")
      }
    } header: {
      Text("Running now").ghost()
    }
    .listRowBackground(Palette.panel)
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

  // The address only once: an untitled site's row already goes by it.
  private var detail: String {
    let local = URL(string: site.localUrl).map { ($0.host() ?? "") + ($0.port.map { ":\($0)" } ?? "") }

    return [site.owner?.label, local ?? site.localUrl].compactMap(\.self).filter { $0 != site.shownTitle }
      .joined(separator: " · ")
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
