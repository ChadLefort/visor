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

    return tickets + pulls + links
  }

  var links: [TicketLink] {
    (ticket.links ?? []).map { link in
      TicketLink(
        id: "link:\(link.target)", symbol: link.url != nil ? LinkKind.url.symbol : "shippingbox",
        title: link.title ?? link.target, detail: link.title == nil ? nil : link.target, url: link.url)
    }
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
