import Foundation
import SwiftUI
import Testing
import VisorKit

@testable import Visor

extension Snapshots {
  @Test func modelProviders() async throws {
    let app = try await FixtureVisor.app()
    let logins = ModelLogins()

    await logins.load(app)
    try #require(logins.status.value?.connected.isEmpty == false, "The fixture Visor has no connected providers.")

    try assertLook(NavigationStack { ModelProvidersView(logins: logins) }.environment(app), named: "model-providers")
  }

  @Test func modelLoginWithACodeToPaste() throws {
    try assertLook(
      loginSheet(
        anthropic,
        #"{"provider":"anthropic","method":"oauth","status":"waiting","url":"https://claude.ai/oauth/authorize","prompt":{"type":"manual_code","message":"Paste the code Anthropic shows after you sign in:","placeholder":"code#state"}}"#
      ), named: "model-login-code")
  }

  @Test func modelLoginWithADeviceCode() throws {
    try assertLook(
      loginSheet(
        #"{"id":"github-copilot","name":"GitHub Copilot","signIn":"GitHub Copilot","apiKey":true,"configured":true,"signOut":true}"#,
        #"{"provider":"github-copilot","method":"oauth","status":"waiting","code":{"userCode":"K7QF-2MXP","verificationUri":"https://github.com/login/device"}}"#
      ), named: "model-login-device")
  }
}

private let anthropic =
  #"{"id":"anthropic","name":"Anthropic","signIn":"Anthropic (Claude Pro/Max)","apiKey":true,"configured":true,"signOut":true}"#

@MainActor
private func loginSheet(_ provider: String, _ login: String) throws -> some View {
  let provider = try JSONDecoder().decode(ModelLoginProvider.self, from: Data(provider.utf8))
  let login = try JSONDecoder().decode(ModelLoginState.self, from: Data(login.utf8))

  return NavigationStack {
    List {
      LoginSteps(provider: provider, login: login, answer: { _ in }, start: { _ in }, open: { _ in })
    }
    .scrollContentBackground(.hidden)
    .navigationTitle(LoginSteps.title(provider, login))
    .navigationBarTitleDisplayMode(.inline)
  }
}
