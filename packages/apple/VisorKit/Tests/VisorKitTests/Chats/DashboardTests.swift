import Foundation
import Testing

@testable import VisorKit

@Test func theDemoDashboardSaysWhatAChatWaitsOn() throws {
  let dashboard = try JSONDecoder().decode(Dashboard.self, from: fixture("dashboard.json"))

  #expect(dashboard.conversation("TEST-428")?.status == .approval)
}

@Test func sectionsComeInTheServersOrderAndNameTheirProjects() throws {
  let captured = String(decoding: try fixture("dashboard.json"), as: UTF8.self)
  let pins = #""pins":[]"#
  let sections = #"""
    "pins":[],"sections":[{"id":"chats","keys":["chat-b","chat-a"]},{"id":"unsorted","keys":[]},\#
    {"id":"project:/work/visor","keys":["TEST-2","chat-c"]},{"id":"project:/work/clones/api","keys":["TEST-1"]}]
    """#

  #expect(captured.contains(pins))

  let dashboard = try JSONDecoder().decode(
    Dashboard.self, from: Data(captured.replacingOccurrences(of: pins, with: sections).utf8))

  #expect(dashboard.section(Dashboard.Section.chats) == ["chat-b", "chat-a"])
  #expect(dashboard.section(Dashboard.Section.unsorted).isEmpty)
  #expect(dashboard.projectSections.map(\.path) == ["/work/visor", "/work/clones/api"])
  #expect(dashboard.projectSections.first?.keys == ["TEST-2", "chat-c"])
}

@Test func messagesTakeSidesOnlyWhenVisorSaysSo() throws {
  let captured = String(decoding: try fixture("dashboard.json"), as: UTF8.self)
  let appearance = #""appearance":{"theme":"one-dark","custom":[]}"#
  let sides = captured.replacingOccurrences(
    of: appearance, with: #""appearance":{"theme":"one-dark","custom":[],"messageSides":true}"#)

  #expect(captured.contains(appearance))
  #expect(try JSONDecoder().decode(Dashboard.self, from: Data(captured.utf8)).messageSides == false)
  #expect(try JSONDecoder().decode(Dashboard.self, from: Data(sides.utf8)).messageSides == true)
}

@Test func pagesHaveDotsBehindThemUntilTheOwnerWantsThemPlain() throws {
  let captured = String(decoding: try fixture("dashboard.json"), as: UTF8.self)
  let appearance = #""appearance":{"theme":"one-dark","custom":[]}"#
  let plain = captured.replacingOccurrences(
    of: appearance, with: #""appearance":{"theme":"one-dark","custom":[],"background":"plain"}"#)

  #expect(captured.contains(appearance))
  #expect(try JSONDecoder().decode(Dashboard.self, from: Data(captured.utf8)).background == .dots)
  #expect(try JSONDecoder().decode(Dashboard.self, from: Data(plain.utf8)).background == .plain)
}

@Test func carriesTheSidebarWidthsEveryDeviceShares() throws {
  let captured = String(decoding: try fixture("dashboard.json"), as: UTF8.self)
  let appearance = #""appearance":{"theme":"one-dark","custom":[]}"#
  let wide = captured.replacingOccurrences(
    of: appearance,
    with: #""appearance":{"theme":"one-dark","custom":[],"sidebarWidths":{"navigation":400,"details":500}}"#)

  #expect(captured.contains(appearance))
  #expect(try JSONDecoder().decode(Dashboard.self, from: Data(captured.utf8)).appearance?.sidebarWidths == nil)
  #expect(
    try JSONDecoder().decode(Dashboard.self, from: Data(wide.utf8)).appearance?.sidebarWidths
      == SidebarWidths(navigation: 400, details: 500))
}

@Test func carriesTheOwnersKeysAndVimMode() throws {
  let captured = String(decoding: try fixture("dashboard.json"), as: UTF8.self)
  let none = #""keybindings":{}"#
  let set = captured.replacingOccurrences(
    of: none, with: #""keybindings":{"app.palette":["Mod+Shift+p"],"vim":{"mappings":[]}},"vim":true"#)

  #expect(captured.contains(none))
  #expect(try JSONDecoder().decode(Dashboard.self, from: Data(captured.utf8)).keyPreferences == KeyPreferences())

  let preferences = try JSONDecoder().decode(Dashboard.self, from: Data(set.utf8)).keyPreferences

  #expect(preferences.vim)
  #expect(preferences.keys.labels("app.palette") == ["⇧⌘P"])
}

@Test func carriesWhatStoppedJiraSyncProjectsAndModels() throws {
  var json = try #require(JSONSerialization.jsonObject(with: fixture("dashboard.json")) as? [String: Any])

  json["jira"] = ["enabled": true, "baseline": true, "error": "Jira said no", "waiting": "TEST-1 waits for a project"]
  json["refusedProjects"] = [["path": "/etc/work", "name": "work", "reason": "Visor keeps out of /etc."]]
  json["modelAvailability"] = [
    "marks": [
      ["provider": "openai-codex", "modelId": "gpt-6-luna", "kind": "refused", "reason": "No plan", "since": "now"]
    ],
    "fallbacks": [],
  ]

  let dashboard = try JSONDecoder().decode(Dashboard.self, from: JSONSerialization.data(withJSONObject: json))

  #expect(dashboard.jira?.troubles == ["Jira sync: Jira said no", "Jira sync: TEST-1 waits for a project"])
  #expect(dashboard.refusedProjects.map(\.reason) == ["Visor keeps out of /etc."])
  #expect(dashboard.modelMarks.map(\.kind) == [.refused])
}
