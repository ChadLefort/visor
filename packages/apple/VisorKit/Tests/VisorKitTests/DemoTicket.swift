import Foundation
import Testing

@testable import VisorKit

func demoTicket(_ changes: [String: Any] = [:]) throws -> Ticket {
  let url = try #require(Bundle.module.url(forResource: "Fixtures/dashboard.json", withExtension: nil))
  let dashboard = try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
  var first = try #require((dashboard["tickets"] as? [[String: Any]])?.first)

  first.merge(changes) { _, new in new }

  return try JSONDecoder().decode(Ticket.self, from: JSONSerialization.data(withJSONObject: first))
}

func demoDashboard(tickets: [Ticket] = [], chats: [Ticket]? = nil) throws -> Dashboard {
  var dashboard = try JSONDecoder().decode(Dashboard.self, from: Data(#"{"tickets":[],"archivedCount":0}"#.utf8))

  dashboard.tickets = tickets
  dashboard.chats = chats

  return dashboard
}
