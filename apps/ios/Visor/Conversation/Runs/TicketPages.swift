import SwiftUI
import VisorKit

struct TicketPages {
  let ticket: Ticket
  let external: TicketLinks?
  let inApp: Bool

  func pull(_ url: String) -> Route? {
    guard inApp, let parts = PullRequestURL.parts(url) else { return nil }

    return .pull("\(parts.owner)/\(parts.name)", parts.number)
  }

  var linked: [TicketLink] {
    let tickets = ticket.chatTickets.map { linked in
      TicketLink(
        id: "ticket:\(linked.key)", symbol: LinkKind.ticket.symbol, title: linked.key, detail: linked.summary,
        mono: true,
        mark: LinkKind.ticket.mark, page: inApp ? .jiraIssue(linked.key) : nil,
        url: external?.linkedJira?[linked.key]?.available)
    }
    let pulls = ticket.pulls.map { pull in
      let repository = PullRequestURL.parts(pull.url).map { "\($0.owner)/\($0.name)" }

      return TicketLink(
        id: "pull:\(pull.url)", symbol: LinkKind.pull.symbol, title: pull.number.issueReference, detail: repository,
        mono: true, mark: repository == nil ? nil : LinkKind.pull.mark, page: self.pull(pull.url),
        url: URL(string: pull.url))
    }
    let links = (ticket.links ?? []).map { link in
      TicketLink(
        id: "link:\(link.target)", symbol: link.url != nil ? LinkKind.url.symbol : "shippingbox",
        title: link.title ?? link.target, detail: link.title == nil ? nil : link.target, url: link.url)
    }

    return tickets + pulls + links
  }
}

struct TicketLink: Identifiable {
  let id: String
  let symbol: String
  let title: String
  let detail: String?
  var mono = false
  var mark: BrandMark?
  var page: Route?
  let url: URL?
}

struct LinkRowLabel: View {
  let symbol: String
  let title: String
  let detail: String?
  var mono = false
  var mark: BrandMark?

  init(_ symbol: String, _ title: String, _ detail: String?, mono: Bool = false, mark: BrandMark? = nil) {
    self.symbol = symbol
    self.title = title
    self.detail = detail
    self.mono = mono
    self.mark = mark
  }

  init(_ item: TicketLink) {
    self.init(item.symbol, item.title, item.detail, mono: item.mono, mark: item.mark)
  }

  var body: some View {
    HStack(spacing: 12) {
      RowIcon(symbol: symbol, mark: mark)

      VStack(alignment: .leading, spacing: 1) {
        Text(title).font(mono ? .mono(14) : .body).foregroundStyle(Palette.text).lineLimit(1)
        if let detail { Text(detail).font(.caption).foregroundStyle(Palette.dim).lineLimit(1) }
      }

      Spacer()
    }
  }
}

struct TicketPlaces: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let pages: TicketPages

  var body: some View {
    let external = pages.external
    let sites = pages.inApp ? app.sites.running(for: pages.ticket.key) : []

    if external != nil || !sites.isEmpty {
      HStack(spacing: 8) {
        if let url = external?.jira.available {
          open("Jira", BrandMark.jira.image, url, page: pages.ticket.shownKey.map(Route.jiraIssue), tint: Palette.blue)
        }
        if let url = external?.github.available {
          open("GitHub", BrandMark.github.image, url, page: pages.pull(url.absoluteString), tint: Palette.purple)
        }
        ForEach(sites) { site in
          if let address = site.address {
            open(site.name, Image(systemName: "globe"), address, page: .site(site), tint: Palette.teal)
          }
        }
        if let url = external?.repository.available, url != external?.github.available {
          open("Repository", Image(systemName: "folder"), url, tint: Palette.muted)
        }
      }
      .padding(.top, 8)
    }
  }

  private func open(_ title: String, _ icon: Image, _ url: URL, page: Route? = nil, tint: Color) -> some View {
    Button {
      if pages.inApp, let page { app.path.append(page) } else { openURL(url) }
    } label: {
      HStack(spacing: 6) {
        icon
        Text(title)
      }
      .font(.subheadline.weight(.semibold))
      .foregroundStyle(tint)
    }
    .buttonStyle(.glass)
    .tint(tint)
  }
}

extension View {
  func externalMark() -> some View {
    HStack {
      self
      Image(systemName: "arrow.up.right").font(.caption.weight(.semibold)).foregroundStyle(Palette.dim)
    }
  }
}
