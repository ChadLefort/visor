import Foundation
import Testing

@testable import VisorKit

@Test func aConnectedJiraShowsItsSiteAndAccount() throws {
  let connection = try fixture("jira-connection.json", as: JiraConnection.self)

  #expect(connection.connected)
  #expect(connection.host == "jira.aperture.example")
  #expect(connection.account?.name.isEmpty == false)
  #expect(connection.text == "Connected")
}

@Test func jiraWithoutATokenSaysWhy() throws {
  let json = #"{"connected":false,"error":"Set JIRA_API_TOKEN to use the Jira view."}"#
  let connection = try JSONDecoder().decode(JiraConnection.self, from: Data(json.utf8))

  #expect(connection.text == "Not connected")
  #expect(connection.host == nil)
  #expect(connection.error == "Set JIRA_API_TOKEN to use the Jira view.")
}
