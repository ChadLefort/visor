import SwiftUI
import VisorKit

struct BrowserStartPage: View {
  @Environment(AppModel.self) private var app
  let open: (URL) -> Void
  @State private var group = ServerGroup.proxied

  enum ServerGroup { case proxied, local }

  var body: some View {
    let running = app.sites.running
    let proxied = running.filter { !Self.address($0).hasPrefix("localhost:") }
    let local = running.filter { Self.address($0).hasPrefix("localhost:") }
    let shown = proxied.isEmpty || local.isEmpty ? running : group == .proxied ? proxied : local

    ScrollView {
      VStack(spacing: 0) {
        VStack(spacing: 6) {
          Text("Browser ready").font(.system(size: 20, weight: .medium)).foregroundStyle(Palette.text)
          Text("Enter an address above, or open a server Visor is running.")
            .font(.system(size: 14))
            .foregroundStyle(Palette.dim)
        }
        .multilineTextAlignment(.center)

        if !running.isEmpty {
          HStack(spacing: Space.sm) {
            Text("Running on this machine").font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.dim)

            Spacer(minLength: 0)

            if !proxied.isEmpty, !local.isEmpty {
              DeskSegments(
                label: "Servers", selection: $group,
                choices: [(.proxied, "Proxied \(proxied.count)"), (.local, "Localhost \(local.count)")])
            }
          }
          .frame(minHeight: 30)
          .padding(.top, Space.xxl)
          .padding(.bottom, Space.sm)

          LazyVGrid(columns: [GridItem(.adaptive(minimum: 240), spacing: 10)], spacing: 10) {
            ForEach(shown) { site in
              StartServerCard(site: site, address: Self.address(site)) {
                if let url = URL(string: site.localUrl) { open(url) }
              }
            }
          }
        }
      }
      .frame(maxWidth: 704)
      .padding(.horizontal, Space.xl)
      .padding(.vertical, Space.xxl)
      .frame(maxWidth: .infinity)
    }
    .defaultScrollAnchor(.center)
    .scrollEdgeFades()
    .background(Palette.bg)
    .task(id: app.client?.server.origin) { await app.sites.load(app.queries) }
  }

  private static func address(_ site: Site) -> String { URL(string: site.localUrl)?.hostAndPort ?? site.localUrl }
}

private struct StartServerCard: View {
  let site: Site
  let address: String
  let open: () -> Void
  @State private var hovering = false

  var body: some View {
    Button(action: open) {
      HStack(spacing: Space.sm) {
        Text(initial)
          .font(.system(size: 15, weight: .semibold))
          .foregroundStyle(Palette.text)
          .frame(width: 36, height: 36)
          .background(Palette.borderSubtle, in: .rect(cornerRadius: 8))

        VStack(alignment: .leading, spacing: 1) {
          if !site.title.isEmpty {
            Text(site.title).font(.system(size: 13.5, weight: .medium)).foregroundStyle(Palette.text)
          }

          Text(address).font(.mono(12)).foregroundStyle(Palette.teal)

          if let owner = site.owner?.label {
            Text(owner).font(.system(size: 12)).foregroundStyle(Palette.dim)
          }
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
      }
      .padding(.horizontal, 14)
      .padding(.vertical, Space.sm)
      .background(hovering ? Palette.panel : Palette.panelDark, in: .rect(cornerRadius: Space.rowRadius))
      .overlay {
        RoundedRectangle(cornerRadius: Space.rowRadius).strokeBorder(hovering ? Palette.teal : Palette.borderSubtle)
      }
      .contentShape(.rect(cornerRadius: Space.rowRadius))
    }
    .buttonStyle(.plain)
    .onHover { hovering = $0 }
    .animation(.easeOut(duration: 0.12), value: hovering)
    .help(site.localUrl)
  }

  private var initial: String {
    let name = site.title.trimmingCharacters(in: .whitespaces)

    return String((name.isEmpty ? address.replacing("localhost:", with: "") : name).prefix(1)).uppercased()
  }
}
