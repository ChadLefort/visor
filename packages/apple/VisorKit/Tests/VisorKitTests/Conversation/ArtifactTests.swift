import Foundation
import JavaScriptCore
import Testing

@testable import VisorKit

private func saved(_ text: String, error: Bool = false) throws -> SavedArtifact? {
  let messages = [
    Message(id: "c1", role: .tool, text: "", toolName: "create_artifact", toolCallId: "1", toolPhase: "call"),
    Message(
      id: "r1", role: .tool, text: text, toolName: "create_artifact", toolCallId: "1", toolPhase: "result",
      error: error),
  ]
  let items = Timeline.items(messages, tools: [])

  guard case .tool(let call) = try #require(items.first) else { return nil }

  return SavedArtifact(call)
}

@Test func readsTheArtifactACallSaved() throws {
  let artifact = try #require(
    try saved(
      #"[{"type":"text","text":"Saved artifact \"Vim · modes\" (id vim-modes, version 2). The owner can open it."}]"#
    ))

  #expect(artifact.id == "vim-modes")
  #expect(artifact.title == "Vim · modes")
  #expect(artifact.version == 2)
  #expect(!artifact.inline)
}

@Test func readsAnArtifactShownInTheChat() throws {
  let artifact = try #require(
    try saved(#"Saved artifact "Usage" (id usage, version 1), shown inline. The owner sees it in the chat."#))

  #expect(artifact.id == "usage")
  #expect(artifact.version == 1)
  #expect(artifact.inline)
}

@Test func findsTheArtifactOnlyWhileTheSavedVersionIsThere() throws {
  let artifact = try #require(try saved(#"Saved artifact "Usage" (id usage, version 1), shown inline."#))
  let listed = { (id: String, versions: String) in
    try JSONDecoder().decode(
      [ArtifactSummary].self,
      from: Data(
        #"[{"id":"\#(id)","title":"Usage","kind":"markdown","versions":\#(versions),"updatedAt":"2026-10-21T00:00:00.000Z"}]"#
          .utf8))
  }

  #expect(artifact.summary(in: try listed("usage", "[2,1]"))?.id == "usage")
  #expect(artifact.summary(in: try listed("usage", "[2]")) == nil)
  #expect(artifact.summary(in: try listed("other", "[1]")) == nil)
}

@Test func leavesOtherAnswersAsTools() throws {
  #expect(try saved("Keep an artifact under 1 MB.", error: true) == nil)
  #expect(try saved("Couldn't read the file.") == nil)
}

@Test func readsArtifactsOfAKindItDoesNotKnow() throws {
  let artifact = try JSONDecoder().decode(
    ArtifactSummary.self,
    from: Data(
      #"{"id":"flow","title":"Flow","kind":"slides","versions":[2,1],"updatedAt":"2026-10-21T00:00:00.000Z","bytes":1}"#
        .utf8))

  #expect(artifact.kind == .other)
  #expect(artifact.kindLabel == "Artifact")
  #expect(
    VisorClient.artifactPath("PROJ 1", artifact.id, version: 1) == "/api/tickets/PROJ%201/artifacts/flow?version=1")
}

@Test func standsClaudeArtifactResultsAloneAndAllowsOnlyClaudeHttpsLinks() throws {
  let artifact = ClaudeArtifact(
    id: "Pegyn9nkfvQ1RM5TEmgawf",
    title: "Design canvas",
    url: "https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf")
  let messages = [
    Message(id: "c1", role: .tool, text: "", toolName: "bash", toolCallId: "1", toolPhase: "call"),
    Message(
      id: "r1", role: .tool, text: "done", toolName: "bash", toolCallId: "1", toolPhase: "result",
      artifacts: [artifact]),
  ]
  let items = Timeline.items(messages, tools: [])

  guard case .tool(let call) = try #require(items.first) else {
    Issue.record("Expected standalone tool item for Claude artifact result")
    return
  }

  #expect(call.result?.artifacts == [artifact])
  #expect(artifact.destination?.absoluteString == artifact.url)
  #expect(ClaudeArtifact(id: "bad", title: "Bad", url: "https://evil.test/artifact/bad").destination == nil)
  #expect(ClaudeArtifact(id: "bad", title: "Bad", url: "http://claude.ai/artifact/bad").destination == nil)
}

@Test func decodesTerminalChatArtifactsAndPreservesThemAcrossModelChange() throws {
  let json = """
    {"harness":"claude","mark":"claude-code","name":"Claude Code","interrupt":"escape","sessionId":"s1",
     "artifacts":[{"id":"abc123","title":"Latest title","url":"https://claude.ai/artifact/abc123"}],
     "messages":[{"id":"r1","role":"tool","text":"ok","toolName":"bash","toolCallId":"1","toolPhase":"result",
       "artifacts":[{"id":"abc123","title":"Older title","url":"https://claude.ai/artifact/abc123"}]}],
     "tools":[],"hasEarlier":false,"candidates":[],"state":"ready","revision":2}
    """
  let snapshot = try JSONDecoder().decode(TerminalChatSnapshot.self, from: Data(json.utf8))
  let updated = snapshot.withModel("claude-opus-4-6")

  #expect(snapshot.latestArtifacts["abc123"]?.title == "Latest title")
  #expect(updated.artifacts == snapshot.artifacts)
  #expect(updated.messages.first?.artifacts?.first?.id == "abc123")
}

@Test func resolvesLatestConversationClaudeArtifactsAndSupportsCodeArtifactPath() throws {
  let latest = ClaudeArtifact(
    id: "code_1",
    title: "Renamed walkthrough",
    url: "https://claude.ai/code/artifact/code_1")
  let stale = ClaudeArtifact(
    id: "code_1",
    title: "Draft walkthrough",
    url: "https://claude.ai/code/artifact/code_1")
  let items = Timeline.items(
    [
      Message(id: "c1", role: .tool, text: "", toolName: "claude_artifact", toolCallId: "1", toolPhase: "call"),
      Message(
        id: "r1", role: .tool, text: "ok", toolName: "claude_artifact", toolCallId: "1", toolPhase: "result",
        artifacts: [stale]),
    ], tools: [])
  let item = try #require(items.first)

  #expect(latest.destination?.absoluteString == "https://claude.ai/code/artifact/code_1")
  #expect(item.claudeArtifacts(latest: [latest.id: latest]) == [latest])
  #expect(item.claudeArtifacts(latest: [:]) == [stale])
}

@Test func readsTheLatestArtifactsOnlyForARowThatHasSome() {
  let reply = TimelineItem.message(Message(id: "a1", role: .assistant, text: "Done."))
  var read = false
  let latest = {
    read = true

    return [String: ClaudeArtifact]()
  }

  #expect(reply.claudeArtifacts(latest: latest()).isEmpty)
  #expect(!read)
}

private func told(by script: String, when happens: String) throws -> [[String: Any]] {
  let context = try #require(JSContext())

  context.evaluateScript(
    """
    var told = [];
    const heard = [], waiting = [], app = { postMessage: (report) => told.push(report) };
    const addEventListener = (name, hears) => heard.push([name, hears]);
    const setTimeout = (run) => waiting.push(run);
    const happen = (name, event = {}, page = () => {}) => {
      for (const [on, hears] of heard) if (on === name) hears(event);
      page();
      for (const run of waiting.splice(0)) run();
    };
    class Element { matches() { return Boolean(this.href); } }
    const element = (more) => Object.assign(new Element(), more);
    const URL = { parse: (href) => ({ href }) };
    const body = element({}), field = element({}), slider = element({});
    const document = { activeElement: null, body, documentElement: element({}) };
    const focus = (at) => { document.activeElement = at; happen('focusin'); };
    const press = (name, more) => {
      const link = element({ href: 'https://example.test/' });
      happen(name, { isTrusted: true, button: 0, ctrlKey: false, composedPath: () => [link], ...more });
    };
    (() => { \(script) })();
    \(happens);
    """)

  #expect(context.exception == nil, "\(context.exception?.toString() ?? "")")

  return try #require(context.objectForKeyedSubscript("told").toArray() as? [[String: Any]])
}

@Test(arguments: ["press('click')", "press('auxclick', { button: 1 })"])
func anInlinePagesLinkOpensOnAClick(press: String) throws {
  let links = try told(by: InlineArtifactScript.reports, when: press).map { $0["link"] as? String }

  #expect(links == ["https://example.test/"])
}

@Test(arguments: [
  "press('contextmenu', { button: 2 })",
  "press('auxclick', { button: 2 })",
  "press('auxclick', { button: 3 })",
  "press('click', { ctrlKey: true })",
  "press('click', { isTrusted: false })",
])
func anInlinePagesLinkStaysShutWithoutAClickOfTheOwners(press: String) throws {
  #expect(try told(by: InlineArtifactScript.reports, when: press).isEmpty)
}

@Test(arguments: [
  ("document.activeElement = body; happen('click')", false),
  ("focus(field)", true),
  ("focus(slider)", true),
  ("focus(slider); document.activeElement = body; happen('focusout')", false),
  ("focus(slider); happen('keydown', {}, () => { document.activeElement = body; })", false),
  ("focus(slider); happen('click', {}, () => { document.activeElement = body; })", false),
  ("body.isContentEditable = true; focus(body)", true),
])
func anInlinePageKeepsTheKeysWhileSomethingInItHasTheFocus(happens: String, keeps: Bool) throws {
  let focused = try told(by: InlineArtifactScript.focusAndWheel, when: happens).compactMap { $0["focused"] as? Bool }

  #expect(focused.first == false)
  #expect(focused.last == keeps)
}
