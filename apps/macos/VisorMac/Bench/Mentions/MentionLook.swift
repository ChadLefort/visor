#if DEBUG
  import AppKit
  import VisorKit

  extension BenchScript {
    func mentionLook(in title: String) async throws -> [String: Any] {
      try await frames.until("The demo never listed \(title).", within: 60) { [app] in
        app.dashboard?.conversations.contains { $0.summary == title } == true
      }

      guard let client = app.client, let chat = app.dashboard?.conversations.first(where: { $0.summary == title })
      else {
        throw BenchFailure("The demo lost \(title).")
      }

      var words = ["@cake", "go run @claude-code/claude-haiku-5-5:low with @subagent"]

      if let definition = try? await client.agentDefinitions().first {
        words.append(MentionHandle.token(definition.name))
      }

      if let workflow = try? await RunWorkflows.load(client).choices.first {
        words.append("on @workflow:\(workflow.id)")
      }

      if let council = try? await client.allCouncils().first { words.append("then @council:\(council.name)") }

      if let folder = UserDefaults.standard.string(forKey: "VisorBenchFolder") {
        let path = "src/chambers.ts"

        words.append("and read @\(path)")
        DraftStore.shared.setFileMentions(
          [FileMention(folder: folder, path: path)], for: DraftStore.chatKey(chat.key, instance: nil))
      }

      let text = words.joined(separator: " ") + " "

      try await open(title)

      let field = try composer()

      field.insertText(text, replacementRange: NSRange(location: 0, length: field.string.utf16.count))
      try await rest(2)
      await picture("all-kinds")
      field.insertText("", replacementRange: NSRange(location: 0, length: field.string.utf16.count))
      try await rest(0.5)

      return ["text": text, "chat": chat.key]
    }
  }
#endif
