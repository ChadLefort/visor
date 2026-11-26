import Foundation
import Testing

@testable import VisorKit

@Test func theBundledContractLoads() {
  #expect(!Contract.shared.tools.isEmpty)
  #expect(!Contract.shared.themes.isEmpty)
  #expect(Contract.shared.media["video"]?.contains("mp4") == true)
  #expect(!Contract.shared.siteTicketParam.isEmpty)
  #expect(!Contract.shared.sessionCookieSuffix.isEmpty)
  #expect(Contract.shared.trustDeviceCookieSuffix == "trust_device")
  #expect(Contract.shared.twoFactorCookieSuffix == "two_factor")
  #expect(Contract.shared.mobileCallbackScheme == "visor://auth")
  #expect(Contract.shared.mobileCallbackUrlScheme == "visor")
  #expect(Contract.shared.totpCodeLength == 6)
  #expect(Contract.shared.backupCodeMinLength == 6)
  #expect(Contract.shared.authEndpoints.authMethods == "/api/auth/methods")
  #expect(Contract.shared.authEndpoints.signIn == "/api/auth/sign-in")
  #expect(Contract.shared.authEndpoints.legacySignIn == "/api/auth/sign-in/username")
  #expect(Contract.shared.authEndpoints.twoFactorVerifyTotp == "/api/auth/two-factor/verify-totp")
  #expect(Contract.shared.authEndpoints.twoFactorVerifyBackup == "/api/auth/two-factor/verify-backup-code")
  #expect(Contract.shared.authEndpoints.oidcMobileStart == "/api/auth/oidc/mobile/start")
  #expect(Contract.shared.authEndpoints.mobileRedeem == "/api/auth/mobile/redeem")
  #expect(Contract.shared.eventStream.staleMs > 0)
  #expect(Contract.shared.eventStream.backoffFirstMs > 0)
  #expect(Contract.shared.eventStream.backoffMaxMs >= Contract.shared.eventStream.backoffFirstMs)
  #expect(Contract.shared.terminal.chatHarnesses.contains("claude"))
  #expect(Contract.shared.terminal.chatEvents.snapshot == "chat_snapshot")
  #expect(Contract.shared.terminal.chatEvents.delta == "chat_delta")
  #expect(Contract.shared.terminal.chatEvents.status == "chat_status")
  #expect(NotificationButtons.server.actions.rexAllow == "VISOR_REX_ALLOW")
  #expect(NotificationButtons.server.actions.rexDeny == "VISOR_REX_DENY")
  #expect(NotificationButtons.server.actions.rexReply == "VISOR_REX_REPLY")
  #expect(NotificationButtons.server.categories["VISOR_REX_APPROVAL"] == ["rexAllow", "rexDeny"])
  #expect(
    NotificationButtons.server.categories["VISOR_REX_QUESTION_2"] == ["rexOption1", "rexOption2", "rexReply"])
}

@Test func everyStreamEventTheAppReadsIsOneTheServerSends() {
  #expect(Set(StreamEvent.allCases.map(\.rawValue)).isSubset(of: Contract.shared.events))
}

@Test func theNeedKindsAreTheServers() {
  #expect(NeedKind.allCases.map(\.rawValue) == Contract.shared.needKinds)
}

@Test func theVocabulariesTheAppBranchesOnAreTheServers() {
  #expect(ServerStatus.allCases.map(\.rawValue) == Contract.shared.serverStatuses)
  #expect(WorkspaceRuntime.allCases.map(\.rawValue) == Contract.shared.workspaceRuntimes)
  #expect(Set(WorkflowMode.allCases.map(\.rawValue)) == Set(Contract.shared.workflowModes))
  #expect(Set(GithubCheckState.allCases.map(\.rawValue)) == Set(Contract.shared.checkStates.keys))
  #expect(ReviewerState.allCases.map(\.rawValue) == Contract.shared.reviewerStates)
}

private struct InkCases: Decodable {
  struct Accent: Decodable {
    let name: String
    let palette: [String: String]
    let ink: String
  }

  struct Badge: Decodable {
    let name: String
    let badge: String
    let ink: String
  }

  let onAccent: [Accent]
  let badgeInk: [Badge]
}

private func inkCases() throws -> InkCases {
  try sharedFixture("packages/shared/src/appearance/ink.fixtures.json")
}

@Test func aBadgeTakesItsInkAsOnTheWeb() throws {
  let cases = try inkCases().badgeInk

  try #require(!cases.isEmpty)

  for item in cases {
    #expect(BadgeInk.on(item.badge) == item.ink, "\(item.name)")
  }
}

@Test func everyRunStateTheServerNamesIsOneTheAppKnows() {
  for state in Contract.shared.runs.labels.keys {
    #expect(RunState(rawValue: state) != nil, "\(state)")
  }
}

@Test func readsHexColoursAsTheWebWritesThem() {
  #expect(RGB(hex: "#ff8000") == RGB(hex: "ff8000"))
  #expect(RGB(hex: "#ff8000")?.green == 0x80)
  #expect(RGB(hex: "#fff") == nil)
  #expect(RGB(hex: "#ff80zz") == nil)
  #expect(RGB(hex: "+ff800") == nil)
}

@Test func textOnTheAccentIsWhicheverReadsBestAsOnTheWeb() throws {
  let cases = try inkCases().onAccent

  try #require(!cases.isEmpty)

  for item in cases {
    let theme = VisorTheme(id: "case", name: item.name, scheme: "dark", palette: item.palette)

    #expect(theme.onAccent == item.ink, "\(item.name)")
  }
}

@Test func aWaitingRunSaysWhyItWaits() throws {
  let run = { (waiting: String?) in
    try JSONDecoder().decode(
      Run.self,
      from: JSONEncoder().encode(["key": "k", "title": "t", "state": "waiting", "waiting": waiting]))
  }

  #expect(try run("question").stateLabel == "Asks a question")
  #expect(try run(nil).stateLabel == "Waiting for you")
}

@Test func readsJiraKeysAsTheServerDoes() {
  #expect(JiraKey.matches("TEST-428"))
  #expect(JiraKey.matches("A-1"))
  #expect(!JiraKey.matches("test-428"))
  #expect(!JiraKey.matches("TEST-428 and more"))
}

@Test func theRexActionsAreTheServers() {
  let carrying: [RexAction] = [
    .goToTab(1), .popup("lazygit"), .newAgent(agent: "pi", place: .home), .closeSession, .renameSession("work"),
    .closeWindow("window:1"), .renameWindow("window:1", label: "build"),
    .movePane("block:a", onto: "block:b", side: .left),
    .breakOut("block:a"),
  ]
  let names = RexCommand.allCases.map { RexAction.command($0).name } + carrying.map(\.name)

  #expect(names.count == Contract.shared.terminal.rexActions.count)
  #expect(Set(names) == Set(Contract.shared.terminal.rexActions))
}

@Test func aBuiltInThemeKeepsItsOwnTerminalColors() throws {
  let theme = try #require(VisorTheme.builtIn.last)

  #expect(theme.terminalColors == theme.terminal)
}

@Test func aThemeTheOwnerMadeTakesTheRestOfItsTerminalFromItsPalette() {
  let theme = VisorTheme(
    id: "mine", name: "Mine", scheme: "dark", palette: ["panel": "#101010", "purple": "#a020f0"],
    terminal: ["red": "#ff0000"])
  let colors = theme.terminalColors

  #expect(colors["background"] == "#101010")
  #expect(colors["magenta"] == "#a020f0")
  #expect(colors["red"] == "#ff0000")
  #expect(colors["green"] == VisorTheme.oneDark.terminal?["green"])
  #expect(Set(colors.keys) == Set(Contract.shared.terminal.fromPalette.keys))
}
