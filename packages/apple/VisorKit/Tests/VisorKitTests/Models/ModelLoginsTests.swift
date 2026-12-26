import Foundation
import Testing

@testable import VisorKit

private func state(_ json: String) throws -> ModelLoginState {
  try JSONDecoder().decode(ModelLoginState.self, from: Data(json.utf8))
}

@Test func readsTheDemosProviders() throws {
  let status = try fixture("model-logins.json", as: ModelLoginStatus.self)

  #expect(!status.connected.isEmpty)
  #expect(!status.addable.isEmpty)
  #expect(status.connected.allSatisfy { $0.signOut == true })
  #expect(status.addable.contains { $0.method == .apiKey })
}

@Test func leavesTheImageSignInToTheWeb() throws {
  let status = try fixture("model-logins.json", as: ModelLoginStatus.self)
  let image = Contract.shared.modelLogin.imageLogin

  #expect(status.providers.contains { $0.id == image })
  #expect(!status.shown.contains { $0.id == image })
}

@Test func offersWhatMostPeopleHaveFirst() throws {
  let provider = { (id: String) in
    #"{"id":"\#(id)","name":"\#(id)","signIn":"\#(id)","apiKey":true,"configured":false}"#
  }
  let list = ["anthropic", "github-copilot", "claude-code"].map(provider).joined(separator: ",")
  let status = try JSONDecoder().decode(ModelLoginStatus.self, from: Data(#"{"providers":[\#(list)]}"#.utf8))

  #expect(status.addable.map(\.id) == ["claude-code", "github-copilot", "anthropic"])
  #expect(status.addable.filter(\.signsItselfIn).map(\.id) == ["claude-code"])
}

private struct ImplicitCase: Decodable {
  struct Chosen: Decodable {
    let provider: String?
  }

  struct Implied: Decodable {
    let provider: String?
    let model: String?
    let thinkingLevel: String?
  }

  let name: String
  let current: Chosen
  let implied: Implied
  let usable: Bool
}

@Test func impliesTheModelTheWebsSetupSaves() throws {
  let path = "packages/shared/src/setup/implicit-model.fixtures.json"
  let statuses = try sharedFixture(path, as: [ModelLoginStatus].self)

  for (item, status) in zip(try sharedFixture(path, as: [ImplicitCase].self), statuses) {
    let implied = status.implicitModel(current: item.current.provider)

    #expect(implied?.provider == item.implied.provider, "\(item.name)")
    #expect(implied?.model == item.implied.model, "\(item.name)")
    #expect(implied?.thinkingLevel == item.implied.thinkingLevel, "\(item.name)")
    #expect(status.usable == item.usable, "\(item.name)")
  }
}

@Test func readsEachStepOfASignIn() throws {
  let select = try state(
    #"{"provider":"anthropic","method":"oauth","status":"waiting","prompt":{"type":"select","message":"Select Anthropic login method:","options":[{"id":"browser","label":"Browser login (default)"},{"id":"copy_code","label":"Copy code login (headless)"}]}}"#
  )

  #expect(select.prompt?.kind == .select)
  #expect(select.prompt?.options?.map(\.id) == ["browser", "copy_code"])
  #expect(select.browser == nil)

  let code = try state(
    #"{"provider":"anthropic","method":"oauth","status":"waiting","url":"https://claude.ai/oauth","prompt":{"type":"manual_code","message":"Paste the code","placeholder":"code#state"}}"#
  )

  #expect(code.prompt?.kind == .manualCode)
  #expect(code.prompt?.placeholder == "code#state")

  let key = try state(
    #"{"provider":"fireworks","method":"api_key","status":"waiting","prompt":{"type":"secret","message":"API key"}}"#)

  #expect(key.method == .apiKey)
  #expect(key.prompt?.kind == .secret)

  let domain = try state(
    #"{"provider":"github-copilot","method":"oauth","status":"waiting","prompt":{"type":"text","message":"GitHub Enterprise URL/domain (blank for github.com)"}}"#
  )

  #expect(domain.prompt?.kind == .text)

  let device = try state(
    #"{"provider":"github-copilot","method":"oauth","status":"waiting","code":{"userCode":"K7QF-2MXP","verificationUri":"https://github.com/login/device"},"message":"Waiting for GitHub"}"#
  )

  #expect(device.code?.userCode == "K7QF-2MXP")
  #expect(device.message == "Waiting for GitHub")

  let failed = try state(#"{"provider":"xai","method":"oauth","status":"failed","error":"The code expired."}"#)

  #expect(failed.status == .failed)
  #expect(failed.error == "The code expired.")
}

@Test func keepsAStepFromANewerServer() throws {
  let newer = try state(
    #"{"provider":"anthropic","method":"passkey","status":"verifying","prompt":{"type":"qr","message":"Scan this"}}"#)

  #expect(newer.method == .unknown("passkey"))
  #expect(newer.status == .unknown("verifying"))
  #expect(newer.prompt?.kind == .unknown("qr"))
}

@Test func opensSafariOnlyForARedirectToTheMac() throws {
  let page = try #require(URL(string: "https://auth.openai.com/oauth/authorize"))
  let waiting = { (placeholder: String) in
    try state(
      #"{"provider":"openai","method":"oauth","status":"waiting","url":"\#(page.absoluteString)","prompt":{"type":"manual_code","message":"Paste the redirect","placeholder":"\#(placeholder)"}}"#
    )
  }

  #expect(try waiting("http://localhost:1455/auth/callback").browser == .safari(page))
  #expect(try waiting("http://127.0.0.1:51121/oauth-callback").browser == .safari(page))
  #expect(try waiting("code#state").browser == .authSession(page))

  let device = try state(
    #"{"provider":"xai","method":"oauth","status":"waiting","code":{"userCode":"ABCD","verificationUri":"https://accounts.x.ai/device"}}"#
  )

  #expect(device.browser == .authSession(try #require(URL(string: "https://accounts.x.ai/device"))))

  let elsewhere = try state(#"{"provider":"x","method":"oauth","status":"waiting","url":"javascript:alert(1)"}"#)

  #expect(elsewhere.browser == nil)
}

private func stubbedClient() throws -> VisorClient {
  VisorClient(
    server: Server(origin: try #require(URL(string: "https://visor.example.com"))), cookie: nil,
    configuration: stubConfiguration())
}

private func sentJSON() throws -> [String: JSONValue] {
  try JSONDecoder().decode([String: JSONValue].self, from: try #require(StubProtocol.seenBody))
}

extension StubbedNetworkTests {
  @Test func signsInAndOutOfAModelProvider() async throws {
    StubProtocol.handler = nil

    let client = try stubbedClient()

    StubProtocol.answer = (200, [:], String(decoding: try fixture("model-logins.json"), as: UTF8.self))
    #expect(try await client.modelLogins().providers.isEmpty == false)
    #expect(StubProtocol.seen?.httpMethod == "GET")
    #expect(StubProtocol.seen?.url?.path == "/api/setup/models")

    StubProtocol.answer = (
      200, [:],
      #"{"provider":"github-copilot","method":"oauth","status":"waiting","code":{"userCode":"K7QF-2MXP","verificationUri":"https://github.com/login/device"}}"#
    )
    #expect(try await client.startModelLogin("github-copilot", .oauth).code?.userCode == "K7QF-2MXP")
    #expect(StubProtocol.seen?.httpMethod == "POST")
    #expect(StubProtocol.seen?.url?.path == "/api/setup/models/login")
    #expect(try sentJSON() == ["provider": .string("github-copilot"), "method": .string("oauth")])

    StubProtocol.answer = (
      200, [:],
      #"{"provider":"fireworks","method":"api_key","status":"waiting","prompt":{"type":"secret","message":"API key"}}"#
    )
    #expect(try await client.startModelLogin("fireworks", .apiKey).prompt?.kind == .secret)
    #expect(try sentJSON()["method"] == .string("api_key"))

    StubProtocol.answer = (200, [:], #"{"ok":true}"#)

    try await client.answerModelLogin("")
    #expect(StubProtocol.seen?.url?.path == "/api/setup/models/answer")
    #expect(try sentJSON() == ["value": .string("")])

    try await client.signOutModelLogin("github-copilot")
    #expect(StubProtocol.seen?.url?.path == "/api/setup/models/logout")
    #expect(try sentJSON() == ["provider": .string("github-copilot")])

    try await client.cancelModelLogin()
    #expect(StubProtocol.seen?.httpMethod == "POST")
    #expect(StubProtocol.seen?.url?.path == "/api/setup/models/cancel")
  }
}
