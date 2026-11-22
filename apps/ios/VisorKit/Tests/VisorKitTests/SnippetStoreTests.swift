import Foundation
import Testing

@testable import VisorKit

private func store(_ saved: String? = nil, flags: [String] = []) -> (SnippetStore, UserDefaults) {
  let defaults = UserDefaults(suiteName: "snippets-\(UUID().uuidString)")!

  if let saved { defaults.set(Data(saved.utf8), forKey: "snippets") }

  for flag in flags { defaults.set(true, forKey: flag) }

  return (SnippetStore(defaults: defaults, key: "snippets"), defaults)
}

private let bothFlags = ["terminalSnippetGroups", "terminalAgentKeys"]
private let id = "6F9619FF-8B86-D011-B42D-00C04FC964FF"

@Test func aNewPhoneStartsWithTheShellsAndTheAgentsSnippets() {
  let (snippets, _) = store()
  let loaded = snippets.load()

  #expect(loaded.contains { $0.group == .shell })
  #expect(loaded.contains { $0.group == .agents && $0.keys == "^c" })
}

@Test func keepsWhatItSaved() {
  let (snippets, _) = store()
  let mine = [TerminalSnippet(name: "deploy", text: "make deploy", group: .agents, keys: "^x")]

  snippets.save(mine)

  #expect(snippets.load() == mine)
}

@Test func readsAListSavedBeforeGroupsAndAddsTheAgents() {
  let (snippets, defaults) = store(#"[{"id":"\#(id)","name":"up","text":"uptime","enter":true}]"#)
  let loaded = snippets.load()

  #expect(loaded.first == TerminalSnippet(id: UUID(uuidString: id)!, name: "up", text: "uptime"))
  #expect(loaded.contains { $0.group == .agents })
  #expect(!defaults.bool(forKey: "terminalSnippetGroups"))
  #expect(SnippetStore(defaults: defaults, key: "snippets").load() == loaded)
}

@Test func leavesOutTheAgentsTheOwnerRemoved() {
  let (snippets, _) = store(
    #"[{"id":"\#(id)","name":"up","text":"uptime","enter":true,"group":"shell"}]"#, flags: bothFlags)

  #expect(snippets.load().map(\.name) == ["up"])
}

@Test func readsAnUnknownGroupFromTheFirstFormatAsTheShells() {
  let (snippets, _) = store(
    #"[{"id":"\#(id)","name":"up","text":"uptime","enter":true,"group":"later"},{"name":"broken"}]"#,
    flags: bothFlags)
  let loaded = snippets.load()

  #expect(loaded.first?.group == .shell)
  #expect(loaded.first?.name == "up")
  #expect(!loaded.contains { $0.name == "broken" })
}

@Test func setsAsideAListItCantRead() {
  let later = #"{"version":3,"snippets":[]}"#
  let (snippets, defaults) = store(later)

  #expect(snippets.load() == SnippetStore.starters)
  #expect(defaults.data(forKey: snippets.unreadKey) == Data(later.utf8))

  snippets.save([])

  #expect(defaults.data(forKey: snippets.unreadKey) == Data(later.utf8))
}
