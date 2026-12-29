import Foundation
import Testing

@testable import VisorKit

private func sent(_ edit: ProjectEdit) throws -> [String: String?] {
  try JSONDecoder().decode([String: String?].self, from: JSONEncoder().encode(edit))
}

@Test func anEditKeepsTheWorktreeDirectoryAndWorkflow() throws {
  let project = try JSONDecoder().decode(
    Project.self,
    from: Data(
      #"{"path":"/work/visor","name":"Visor","color":"teal","iconVersion":"3","worktreeFolder":"/work/trees","workflow":"ship"}"#
        .utf8))
  var edit = ProjectEdit(project)

  edit.name = "  Visor app  "
  edit.icon = "code"

  #expect(
    try sent(edit) == [
      "path": "/work/visor", "name": "Visor app", "color": "teal", "icon": "code", "worktreeFolder": "/work/trees",
      "workflow": "ship",
    ])

  edit.workflow = "review"
  #expect(try sent(edit)["workflow"] == "review")

  edit.workflow = nil
  #expect(try sent(edit).keys.contains("workflow") == false)
}

@Test func aProjectWithNoLookSavesTheDefaults() throws {
  var edit = ProjectEdit(Project(path: "/work/site"))

  #expect(!edit.isReady)

  edit.color = "blue"
  #expect(edit.isReady)
  #expect(try sent(edit) == ["path": "/work/site", "name": "site", "color": "blue", "icon": "auto"])

  edit.vm = "/work/site"
  #expect(try sent(edit)["vm"] == "/work/site")

  var moved = ProjectEdit(Project(path: "/work/site", name: "site", vm: "/work/site"))

  moved.vm = nil
  #expect(try sent(moved)["vm"] == .some(nil))

  edit.name = "   "
  #expect(!edit.isReady)
}

@Test func anEditKeepsTheProjectsOwnMemoryBudget() throws {
  let project = try JSONDecoder().decode(
    Project.self, from: Data(#"{"path":"/work/visor","name":"Visor","memoryBudget":12000}"#.utf8))
  var edit = ProjectEdit(project)

  edit.name = "Visor app"

  let body = try JSONSerialization.jsonObject(with: JSONEncoder().encode(edit)) as? [String: Any]

  #expect(body?["memoryBudget"] as? Int == 12000)
}
