import Foundation
import Testing

@testable import VisorKit

private struct RunsInCases: Decodable {
  struct Place: Decodable {
    let repository: String?
    let workspaceRuntime: String?
    let vm: String?

    func ticket() throws -> Ticket {
      try demoTicket([
        "repository": repository ?? NSNull(), "workspaceRuntime": workspaceRuntime ?? NSNull(), "vm": vm ?? NSNull(),
      ])
    }
  }

  struct Label: Decodable {
    let ticket: Place
    let label: String
  }

  struct Pick: Decodable {
    let usual: String?
    let offered: [String?]
    let picked: RunsIn.Pick?
    let runsIn: String?

    private enum CodingKeys: String, CodingKey { case usual, offered, picked, runsIn }

    init(from decoder: any Decoder) throws {
      let container = try decoder.container(keyedBy: CodingKeys.self)

      usual = try container.decodeIfPresent(String.self, forKey: .usual)
      offered = try container.decode([String?].self, forKey: .offered)
      picked =
        container.contains(.picked) ? RunsIn.Pick(try container.decodeIfPresent(String.self, forKey: .picked)) : nil
      runsIn = try container.decodeIfPresent(String.self, forKey: .runsIn)
    }
  }

  struct Asked: Decodable {
    struct What: Decodable {
      let files: Bool
      let `where`: Bool
    }

    let asks: What
    let vm: String?
    let asked: Bool
  }

  struct Suggested: Decodable {
    let offered: [String?]
    let picked: RunsIn.Pick?
    let place: String?

    private enum CodingKeys: String, CodingKey { case offered, picked, place }

    init(from decoder: any Decoder) throws {
      let container = try decoder.container(keyedBy: CodingKeys.self)

      offered = try container.decode([String?].self, forKey: .offered)
      picked =
        container.contains(.picked) ? RunsIn.Pick(try container.decodeIfPresent(String.self, forKey: .picked)) : nil
      place = try container.decodeIfPresent(String.self, forKey: .place)
    }
  }

  struct Answer: Decodable {
    let picked: String?
    let project: String?
    let starts: String?
  }

  let labels: [Label]
  let picks: [Pick]
  let asks: [Asked]
  let suggested: [Suggested]
  let answers: [Answer]
}

private let runsInCases = "packages/shared/src/vms/runs-in.fixtures.json"

private func body(_ value: some Encodable) throws -> [String: JSONValue] {
  try JSONDecoder().decode([String: JSONValue].self, from: JSONEncoder().encode(value))
}

private func vm(_ folder: String, clone: Bool = false) -> Vm {
  Vm(name: "site-1", folder: folder, running: true, clone: clone, network: "internet", image: "devvm")
}

@Test func aChatSaysWhereItRunsAsTheWebDoes() throws {
  for item in try sharedFixture(runsInCases, as: RunsInCases.self).labels {
    #expect(try item.ticket.ticket().runsInLabel == item.label)
  }
}

@Test func aPathInAVmReadsAsTheVmHasIt() {
  #expect(RunsIn.shown("/in-vm/work/site") == "/work/site")
  #expect(RunsIn.shown("/work/site") == "/work/site")
  #expect(FileReference.resolve("/work/site/src/a.ts", in: "/in-vm/work/site", paths: ["src/a.ts"])?.file == "src/a.ts")
}

@Test func aPickedVmStaysPickedAcrossPlaces() throws {
  for item in try sharedFixture(runsInCases, as: RunsInCases.self).picks {
    let answer = RunsIn(vm: item.usual, choices: item.offered.map { RunsIn.Choice(vm: $0, label: $0 ?? "") })

    #expect(answer.resolved(item.picked) == item.runsIn)
  }
}

@Test func aStartAsksWhatTheWebAsks() throws {
  let cases = try sharedFixture(runsInCases, as: RunsInCases.self)

  for item in cases.asks {
    let json = """
      {"asks":{"project":"/work/site","where":\(item.asks.where),"files":\(item.asks.files)},"vm":null,"choices":[
        {"vm":null,"label":"This computer"},{"vm":"/work/site","label":"site VM","copies":true},
        {"vm":"/work","label":"work VM","copies":false}]}
      """
    let runsIn = try JSONDecoder().decode(RunsIn.self, from: Data(json.utf8))

    #expect(runsIn.asksAtStart(in: item.vm) == item.asked)
  }

  for item in cases.suggested {
    let runsIn = RunsIn(vm: nil, choices: item.offered.map { RunsIn.Choice(vm: $0, label: $0 ?? "") })

    #expect(runsIn.suggested(item.picked) == item.place)
  }

  for item in cases.answers { #expect(RunsIn.afterAnswer(item.picked, project: item.project) == item.starts) }
}

private struct ForkCases: Decodable {
  struct Case: Decodable {
    let kind: String
    let repository: String?
    let workspace: String?
    let workspaceRuntime: String?
    let forks: Bool
  }

  let cases: [Case]
}

@Test func onlyWorkOnThisComputerForksToPi() throws {
  for item in try sharedFixture("packages/shared/src/chats/pi-handoff.fixtures.json", as: ForkCases.self).cases {
    let ticket = try demoTicket([
      "kind": item.kind, "repository": item.repository ?? NSNull(), "workspace": item.workspace ?? NSNull(),
      "workspaceRuntime": item.workspaceRuntime ?? NSNull(),
    ])

    #expect(ticket.canForkToPi == item.forks)
  }
}

@Test func aNewChatSendsItsVmOnlyOncePicked() throws {
  var chat = NewChat(content: "Look at the turret")

  #expect(try body(chat)["vm"] == nil)

  chat.vm = .vm("new")
  #expect(try body(chat)["vm"] == .string("new"))

  chat.vm = .computer
  #expect(try body(chat)["vm"] == .null)
}

@Test func aChatAboutCodeRunsWhereTheCodeIs() throws {
  #expect(try body(NewChat.about("/work/site", "Why?"))["vm"] == .null)
  #expect(try body(NewChat.about("/in-vm/work/site", "Why?"))["vm"] == nil)
}

@Test func aVmStateThisAppDoesNotKnowIsAStepWithoutWords() throws {
  let states = try JSONDecoder().decode([VmState].self, from: Data(#"["stopped","installing","polishing"]"#.utf8))

  #expect(states == [.stopped, .step("installing"), .step("polishing")])
  #expect(states.map { $0.words != nil } == [false, true, false])
}

@Test func aChatBeingSetUpReadsItsMessageAndError() throws {
  let ticket = try demoTicket(["starting": ["message": "Fix the lift", "error": "No room"], "vmState": "making"])

  #expect(ticket.starting == Ticket.Starting(message: "Fix the lift", error: "No room"))
  #expect(ticket.vmState?.words != nil)
}

@Test func aStoppedVmIsNotAskedAgain() {
  let stopped = VisorError(status: 503, message: "This chat’s VM is stopped.", code: "vm-stopped")

  #expect(stopped.vmStopped && stopped.refused)
  #expect(!VisorError(status: 503, message: "Busy").refused)
}

@Test func aVmSaysWhyItCannotRunAModel() throws {
  let refusal = { (provider: String, inVm: Bool) in
    VmModels.refusal(ModelReference(provider: provider, modelId: "glados"), listed: nil, inVm: inVm)
  }

  #expect(refusal("antigravity", true)?.contains("Antigravity") == true)
  #expect(refusal("antigravity", false) == nil)
  #expect(refusal("claude-code", true) == nil)
  #expect(refusal("openai-codex", true) == nil)
  #expect(VmModels.refusal(nil, listed: nil, inVm: true) == nil)

  let packaged = try JSONDecoder().decode(
    ModelOption.self,
    from: Data(
      #"{"provider":"aperture","id":"glados","name":"GLaDOS","contextWindow":null,"thinkingLevels":[],"notInVm":true}"#
        .utf8))
  let chosen = ModelReference(packaged)

  #expect(VmModels.refusal(chosen, listed: packaged, inVm: true)?.contains("Pi package") == true)
  #expect(VmModels.refusal(chosen, listed: packaged, inVm: false) == nil)
}

@Test func aVmIsOfferedOnlyModelsItCanRun() throws {
  let model = { (provider: String, more: String) in
    #"{"provider":"\#(provider)","id":"glados","name":"GLaDOS","contextWindow":null,"thinkingLevels":[]\#(more)}"#
  }
  let listed = [model("openai-codex", ""), model("antigravity", ""), model("aperture", #","notInVm":true"#)]
  let models = try JSONDecoder().decode([ModelOption].self, from: Data("[\(listed.joined(separator: ","))]".utf8))

  #expect(VmModels.offered(models, inVm: true).map(\.provider) == ["openai-codex"])
  #expect(VmModels.offered(models, inVm: false) == models)
}

@Test func aSavedVmStaysInTheListWhenItIsNoLongerOffered() {
  #expect(RunsIn(vm: nil, choices: []).choices(with: nil).isEmpty)
  #expect(RunsIn(vm: nil, choices: []).choices(with: "/work/site").map(\.vm) == [nil, "/work/site"])
}

@Test func deletingAVmSaysWhatGoesWithIt() {
  let site = Project(path: "/work/site", name: "site", vm: "/work")
  let shared = VmDeletion(of: vm("/work"), for: site, in: nil)
  let copy = VmDeletion(of: vm("/work/site", clone: true), for: site, in: nil)

  #expect(shared.title == "Delete work VM?")
  #expect(shared.lines.count == 2 && shared.lines[0].contains("site-1"))
  #expect(shared.lines.last != copy.lines.last)
}

@Test func rebuildingAsksOnlyWhereSomethingIsLost() throws {
  let shared = VmRebuild(of: vm("/work"))
  let copy = VmRebuild(of: vm("/work/site", clone: true))
  let question = try #require(shared.question)

  #expect(question.title == "Rebuild work VM?")
  #expect(question.lines.joined().contains("Docker"))
  #expect(copy.question == nil && copy.action != shared.action)
  #expect(VmAction.rebuild.failed(vm("/work")) == "Couldn't rebuild work VM")
  #expect(VmAction.rebuild.failed(vm("/work/site", clone: true)) == "Couldn't update the tools in site VM")
}

extension StubbedNetworkTests {
  @MainActor
  @Test func anEditedTodoAsksAgainWhereItRuns() async throws {
    let answers = [#"{"vm":null,"choices":[]}"#, #"{"vm":"/work/site","choices":[]}"#]

    StubProtocol.handler = { _ in (200, ["Content-Type": "application/json"], answers[0]) }
    defer { StubProtocol.handler = nil }

    let server = Server(origin: try #require(URL(string: "https://glados.aperture.example")))
    let queries = QueryStore(
      client: VisorClient(server: server, cookie: nil, configuration: stubConfiguration()), disk: nil)
    let todo = { (revision: Int) in
      let json = """
        {"id":"t1","title":"Fix the lift","notes":"","revision":\(revision),"createdAt":"2026-11-01T00:00:00Z",
        "updatedAt":"2026-11-01T00:00:00Z"}
        """

      return try JSONDecoder().decode(OwnerTodo.self, from: Data(json.utf8))
    }

    #expect(try await queries.fetch(VmsService.runsIn(todo: todo(1))).vm == nil)
    #expect(StubProtocol.seen?.url?.path == "/api/todos/t1/runs-in")

    StubProtocol.handler = { _ in (200, ["Content-Type": "application/json"], answers[1]) }
    #expect(try await queries.fetch(VmsService.runsIn(todo: todo(1))).vm == nil)
    #expect(try await queries.fetch(VmsService.runsIn(todo: todo(2))).vm == "/work/site")
  }

  @Test func aRebuildSaysItWasConfirmedOnlyWhenItWas() async throws {
    #expect(try await sent(VmsService.rebuild("/work", confirmed: true)).body["confirmed"] == .bool(true))
    #expect(try await sent(VmsService.rebuild("/work", confirmed: false)).body == ["folder": .string("/work")])
  }

  @Test func longVmWorkOutlastsTheServersOwnLimit() async throws {
    let limits = Contract.shared.vms.limitsMs

    #expect(try await sent(VmsService.rebuild("/work", confirmed: true)).timeout > limits.rebuild / 1000)
    #expect(try await sent(VmsService.remove("/work")).timeout > limits.remove / 1000)

    for action in [VmsService.start("/work"), VmsService.restart("/work")] {
      #expect(try await sent(action).timeout > limits.usual / 1000)
    }
  }

  @Test func whatStartsAStoppedVmWaitsForIt() async throws {
    let limit = Contract.shared.vms.limitsMs.usual / 1000
    let again = Mutation { try await $0.startAgain("chat-1") }
    let message = { (inVm: Bool) in Mutation { try await $0.sendMessage("Hi", to: "chat-1", inVm: inVm) } }

    #expect(try await sent(again).timeout > limit)
    #expect(try await sent(message(true)).timeout > limit)
    #expect(try await sent(message(false)).timeout < limit)
  }

  @Test func settingUpAProjectSendsOnlyWhatWasAsked() async throws {
    let files = VmsService.setUp("/work/site", files: [".env"])
    let both = VmsService.setUp("/work/site", place: .computer)

    #expect(try await sent(files).body == ["path": .string("/work/site"), "files": .array([.string(".env")])])
    #expect(try await sent(both).body == ["path": .string("/work/site"), "vm": .null])
  }

  @Test func aTicketSendsItsVmOnlyOncePicked() async throws {
    let answer = #"{"key":"PROJ-1"}"#

    #expect(try await sent(JiraService.startWork(on: "PROJ-1", in: nil), answer: answer).body == [:])
    #expect(try await sent(JiraService.startWork(on: "PROJ-1", in: .computer), answer: answer).body == ["vm": .null])
    #expect(
      try await sent(JiraService.startWork(on: "PROJ-1", in: .vm("new")), answer: answer).body
        == ["vm": .string("new")])
  }

  @Test func allowingAHostNamesTheVmAndThePort() async throws {
    let host = try JSONDecoder().decode(
      BlockedHost.self, from: Data(#"{"host":"cake.example","port":443,"count":2,"lastAt":"2026-01-01"}"#.utf8))

    #expect(host.words(\.host) == "cake.example:443 is blocked")
    #expect(
      try await sent(VmsService.allow(host, in: "/work/site")).body
        == ["folder": .string("/work/site"), "host": .string("cake.example"), "port": .number(443)])
  }

  private static let site =
    #"{"name":"site-1","folder":"/work","running":true,"clone":false,"network":"internet","image":"devvm"}"#

  private func sent<Value>(
    _ mutation: Mutation<Value>, answer: String = site
  ) async throws -> (body: [String: JSONValue], timeout: Double) {
    StubProtocol.handler = { _ in (200, ["Content-Type": "application/json"], answer) }
    defer { StubProtocol.handler = nil }

    let client = VisorClient(
      server: Server(origin: try #require(URL(string: "https://glados.aperture.example"))), cookie: nil,
      configuration: stubConfiguration())

    _ = try await mutation.send(client)

    let body = try #require(StubProtocol.seenBody)

    return (
      try JSONDecoder().decode([String: JSONValue].self, from: body),
      try #require(StubProtocol.seen).timeoutInterval
    )
  }
}

@Test func aCronFollowsItsProjectUntilTheSwitchIsUsed() throws {
  let projects = [Project(path: "/work/site", name: "site", vm: "/work/site")]
  var draft = CronDraft(nil)

  #expect(!draft.runsInVm(among: projects))
  draft.project = "/work/site"
  #expect(draft.runsInVm(among: projects))
  draft.inVm = false
  #expect(!draft.runsInVm(among: projects))

  let tools = { (json: String) in try JSONDecoder().decode(VmTools.self, from: Data(json.utf8)) }

  #expect(draft.vmNote(runsInVm: false, tools: try tools(#"{"cli":["vm-copies"],"vm":true}"#)) == nil)
  #expect(draft.vmNote(runsInVm: true, tools: nil) == VmWords.shared.cron.project)
  #expect(try tools(#"{"cli":["vm-copies"],"vm":false}"#).missing == VmWords.shared.cron.install)
  #expect(try tools(#"{"cli":[],"vm":false}"#).missing == VmWords.shared.cron.update)
}

private struct MachineCase: Decodable {
  let address: String
  let machine: String
}

@Test func aRunInAVmOpensOnTheMachineThatHasIt() throws {
  for each in try sharedFixture("packages/shared/src/link/vm-machine.fixtures.json", as: [MachineCase].self) {
    #expect(RunsIn.machine(each.address) == each.machine)
  }
}
