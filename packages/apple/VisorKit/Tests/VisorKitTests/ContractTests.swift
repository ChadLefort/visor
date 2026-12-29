import Foundation
import Testing

@testable import VisorKit

@Test func theBundledContractLoads() {
  #expect(!Contract.shared.tools.isEmpty)
  #expect(!Contract.shared.themes.isEmpty)
  #expect(Contract.shared.media["video"]?.contains("mp4") == true)
  #expect(!Contract.shared.siteTicketParam.isEmpty)
  #expect(!Contract.shared.sessionCookieSuffix.isEmpty)
  #expect(!Contract.shared.oidcPresetIds.isEmpty)
  #expect(Contract.shared.eventStream.staleMs > 0)
  #expect(Contract.shared.eventStream.backoffFirstMs > 0)
  #expect(Contract.shared.eventStream.backoffMaxMs >= Contract.shared.eventStream.backoffFirstMs)
  #expect(Contract.shared.usagePoll.loadingMs > 0)
  #expect(Contract.shared.mcpConnectingPollMs > 0)
  #expect(Contract.shared.terminal.chatHarnesses.contains("claude"))
  #expect(!Contract.shared.terminal.chatEvents.snapshot.isEmpty)
  #expect(!Contract.shared.imageRefs.header.isEmpty)
  #expect(!Contract.shared.imageRefs.value.isEmpty)
  #expect(!NotificationButtons.server.categories.isEmpty)
  #expect(Contract.shared.modelLogin.pollMs > 0)
  #expect(!Contract.shared.modelLogin.imageLogin.isEmpty)
  #expect(EarlierMessagesRules.shared.maxPages > 0)
  #expect(EarlierMessagesRules.shared.prefetchReach(in: 500) == EarlierMessagesRules.shared.nearPixels)
  #expect(EarlierMessagesRules.shared.prefetchReach(in: 1200) == 1200 * EarlierMessagesRules.shared.nearScreens)
}

@Test func onlyABranchNameTheServerTakesMovesAChatIntoAWorktree() {
  #expect(BranchName.accepts("AP-12-fix.login_v2"))
  #expect(!BranchName.accepts("-leading-dash"))
  #expect(!BranchName.accepts("has space"))
  #expect(!BranchName.accepts("brånch"))
  #expect(!BranchName.accepts(String(repeating: "a", count: 121)))
}

@Test func everyStepOfAVmHasWords() {
  let steps = Contract.shared.vms.setup

  #expect(!steps.isEmpty)
  #expect(steps.keys.allSatisfy { VmState(rawValue: $0)?.words == steps[$0] })
}

@Test func everyStreamEventTheAppReadsIsOneTheServerSends() {
  #expect(Set(StreamEvent.allCases.map(\.rawValue)).isSubset(of: Contract.shared.events))
}

@Test func theBackgroundsAreTheServers() {
  #expect(Set(PageBackground.allCases.map(\.rawValue)) == Set(Contract.shared.backgrounds.keys))
}

@Test func theNeedKindsAreTheServers() {
  #expect(NeedKind.allCases.map(\.rawValue) == Contract.shared.needKinds)
  #expect(NeedMark.allCases.map(\.rawValue) == Contract.shared.needMarks)
  #expect(CalendarIcon.allCases.map(\.rawValue) == Contract.shared.calendarIcons)
}

@Test func theVocabulariesTheAppBranchesOnAreTheServers() {
  #expect(ServerStatus.allCases.map(\.rawValue) == Contract.shared.serverStatuses)
  #expect(ContainerHealth.allCases.map(\.rawValue) == Contract.shared.containerHealths)
  for health in ContainerHealth.allCases {
    #expect(Contract.shared.beszel.containerHealthText[health.rawValue] != nil, "\(health)")
  }
  #expect(!ServerRanges.overview.isEmpty)
  #expect(Set(ServerRanges.overview).isSubset(of: Set(ServerRanges.all)))
  for range in ServerRanges.all { #expect(Contract.shared.beszel.rangeSpans[range] != nil, "\(range)") }
  #expect(Set(WorkspaceRuntime.allCases.map(\.rawValue)) == Set(Contract.shared.startRuntimes.keys))
  #expect(VmNetwork.allCases.map(\.rawValue) == Contract.shared.vmNetworks)
  #expect(VmAction.allCases.map(\.rawValue) == Contract.shared.vmActions)
  #expect(Set(WorkflowMode.allCases.map(\.rawValue)) == Set(Contract.shared.workflowModes))
  #expect(Set(GithubCheckState.allCases.map(\.rawValue)) == Set(Contract.shared.checkStates.keys))
  #expect(ReviewerState.allCases.map(\.rawValue) == Contract.shared.reviewerStates)
  #expect(TwoFactorMethod.allCases.map(\.rawValue) == Contract.shared.twoFactorMethods)
  #expect(OidcPreset.allCases.map(\.rawValue) == Contract.shared.oidcPresetIds)
  #expect(TerminalChatAgentState.allCases.map(\.rawValue) == Contract.shared.terminal.chatAgentStates)
  #expect(TerminalChatInterrupt.allCases.map(\.rawValue) == Contract.shared.terminal.chatInterrupts)
  #expect(Set(TerminalChatKey.allCases.map(\.rawValue)) == Set(Contract.shared.terminal.chatKeys))
  #expect(TerminalChatState.allCases.map(\.rawValue) == Contract.shared.terminal.chatStates)
  #expect(TerminalChatQuestionSubmitMode.allCases.map(\.rawValue) == Contract.shared.terminal.chatSubmitModes)
  #expect(Set(TicketKind.allCases.map(\.rawValue)) == Set(Contract.shared.ticketKinds.keys))
  #expect(rawValues(of: CouncilMember.Role.self, but: .other) == Set(Contract.shared.council.headings.keys))
  #expect(rawValues(of: CouncilMember.State.self, but: .other) == Set(Contract.shared.council.states.keys))
  #expect(Set(RexStatus.allCases.map(\.rawValue)) == Set(Contract.shared.terminal.rexStatuses))
}

func rawValues<Value>(of _: Value.Type, but fallback: Value? = nil) -> Set<String>
where Value: CaseIterable & RawRepresentable & Equatable, Value.RawValue == String {
  Set(Value.allCases.filter { $0 != fallback }.map(\.rawValue))
}

@Test func theWireValuesTheAppReadsAreTheServers() throws {
  let read: [String: Set<String>] = [
    "messageRoles": rawValues(of: MessageRole.self),
    "councilPhases": rawValues(of: CouncilRun.Phase.self, but: .other),
    "pullStates": rawValues(of: PullState.self),
    "mergeStatuses": rawValues(of: GithubMergeStatus.self),
    "mergeOutcomes": rawValues(of: GithubMergeOutcome.self),
    "memoryKinds": rawValues(of: MemorySummary.Kind.self, but: .other),
    "memoryVerdicts": rawValues(of: MemoryEntry.Verdict.self, but: .other),
    "gitSegmentHalves": rawValues(of: GitSegment.Half.self, but: .unknown),
    "loginMethods": rawValues(of: LoginMethod.self),
    "loginStatuses": rawValues(of: ModelLoginState.Status.self),
    "loginPrompts": rawValues(of: LoginPrompt.Kind.self),
    "usageErrorCodes": rawValues(of: ProviderUsage.ErrorCode.self),
    "usageErrorReasons": rawValues(of: ProviderUsage.ErrorReason.self),
    "mcpServerStatuses": rawValues(of: McpServer.Status.self, but: .unknown),
    "skillStatuses": rawValues(of: SkillCheck.Status.self, but: .unknown),
    "workspaceModes": rawValues(of: WorkspaceMode.self),
    "instructionsFileStates": rawValues(of: InstructionsFile.State.self, but: .unknown),
    "connectionStates": rawValues(of: Connection.State.self, but: .unknown),
    "botMarks": rawValues(of: BotMark.State.self, but: .unknown),
    "botKinds": rawValues(of: BotOverview.Kind.self, but: .unknown),
    "pairingStates": rawValues(of: PairingSide.State.self),
  ]

  for (name, values) in read {
    let sent = try #require(Contract.shared.wireValues[name], "\(name)")

    #expect(Set(sent) == values, "\(name)")
  }

  let known: [String: (String) -> Bool] = [
    "ticketStatuses": { TicketStatus(rawValue: $0) != nil },
    "gitActions": { GitAction.Kind(rawValue: $0) != nil },
    "errorReportStates": { ErrorReportsStatus.State(rawValue: $0) != nil },
    "activityStatuses": { ActivityStatus(rawValue: $0) != nil },
  ]

  for (name, knows) in known {
    for value in try #require(Contract.shared.wireValues[name], "\(name)") {
      #expect(knows(value), "\(name): \(value)")
    }
  }

  #expect(rawValues(of: ArtifactSummary.Kind.self, but: .other) == Set(Contract.shared.artifacts.kinds.keys))
  #expect(rawValues(of: PullReview.self, but: PullReview.none) == Set(Contract.shared.pullReviews.keys))
  #expect(rawValues(of: McpServer.Status.self, but: .unknown) == Set(Contract.shared.mcpStatuses.keys))
}

@Test func everySettingThePhoneNamesIsOneTheServerTakes() throws {
  let keys = Set(SettingKey.allCases.map(\.rawValue))

  #expect(keys.isSubset(of: Contract.shared.settings.keys))
  #expect(Set(Contract.shared.settings.ranges.keys).isSubset(of: keys))

  let cap = try #require(SettingKey.automaticSpendCap.range)

  #expect(!cap.allows(0))
  #expect(cap.allows(0.01))
}

@Test func eachWebProviderIsOfferedOnce() {
  for choices in [WebProviders.search.choices, WebProviders.fetch.choices] {
    #expect(!choices.isEmpty)
    #expect(Set(choices.map(\.id)).count == choices.count)
  }
}

@Test func everyThinkingLevelTheServerNamesIsOneTheAppKnows() {
  for level in Contract.shared.thinkingLevels {
    #expect(ThinkingLevel(rawValue: level) != nil, "\(level)")
  }
}

@Test func everyIconTheServerNamesHasASymbol() {
  for (name, tool) in Contract.shared.tools {
    if let icon = tool.icon { #expect(ToolPresentation.symbol(icon) != nil, "\(name)") }
  }

  for icon in ProjectRules.server.icons { #expect(ProjectRules.symbol(icon.id) != nil, "\(icon.id)") }

  for condition in Contract.shared.weatherWords.keys {
    #expect(HomeWeather.knownSymbol(condition) != nil, "\(condition)")
  }

  for role in Contract.shared.stageAgentRoles { #expect(StageAgent.symbol(role: role) != nil, "\(role)") }
}

@Test func homeCardKindsAndWeatherViewsAreTheServers() {
  #expect(HomeCard.Kind.allCases.map(\.rawValue) == Contract.shared.home.kinds)
  #expect(HomeCard.Shows.allCases.map(\.rawValue) == Contract.shared.home.shows)
}

@Test func onlyAChatHasNoStagesToMarkDoneOrLeave() {
  #expect(TicketKind.allCases.filter { !$0.hasStages } == [.chat])
}

@Test func everyMobileSignInErrorCodeHasDedicatedCopy() {
  let codes = Contract.shared.mobileSignInErrorCodes

  for code in [
    codes.oidcUnavailable, codes.passkeyUnavailable, codes.providerUnavailable, codes.invalidRequest,
    codes.unauthorized, codes.accessDenied,
  ] {
    #expect(!MobileAuthCallback.errorMessage(for: code).contains(code), "\(code)")
    #expect(MobileAuthCallback.isKnownErrorCode(code), "\(code)")
  }

  #expect(!MobileAuthCallback.isKnownErrorCode("unknown_error"))
  #expect(!Contract.shared.mobileLoopbackCallback.hosts.isEmpty)
  #expect(Contract.shared.mobileLoopbackCallback.timeoutMs > 0)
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

@Test func everyGitRefusalAndPillTheServerNamesIsOneTheAppKnows() {
  let git = Contract.shared.git

  for reason in git.refusals {
    #expect(GitActionResult.Refusal(rawValue: reason) != nil, "\(reason)")
  }

  for kind in git.pills {
    #expect(GitPill.Kind(rawValue: kind) != nil, "\(kind)")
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
    .closeWindow("window:1"), .renameWindow("window:1", label: "build"), .renameBlock("block:a", label: "logs"),
    .movePane("block:a", onto: "block:b", side: .left),
    .breakOut("block:a"), .moveSession(before: nil), .moveWindow("window:1", before: "window:2"),
  ]
  let names = RexCommand.allCases.map { RexAction.command($0).name } + carrying.map(\.name)

  #expect(names.count == Contract.shared.terminal.rexActions.count)
  #expect(Set(names) == Set(Contract.shared.terminal.rexActions))
}

@Test func aBuiltInThemeKeepsItsOwnTerminalColors() throws {
  let theme = try #require(VisorTheme.builtIn.last)

  #expect(theme.terminalColors == theme.terminal)
}

@Test func textAndIconsReadOnThePanelOfEveryBuiltInTheme() throws {
  for theme in VisorTheme.builtIn {
    let color = { (key: String) in try #require(theme.hex(key).flatMap(RGB.init(hex:)), "\(theme.name) \(key)") }
    let panel = try color("panel")

    #expect(try color("text").contrast(with: panel) >= 4.5, "\(theme.name)")
    #expect(try color("accent").contrast(with: panel) >= 3, "\(theme.name)")
  }
}

@Test func aThemesOwnColorsReadOnATintOfThemselves() throws {
  for theme in VisorTheme.builtIn {
    let color = { (key: String) in try #require(theme.hex(key).flatMap(RGB.init(hex:)), "\(theme.name) \(key)") }
    let tinted = try color("panel").mixed(toward: color("green"), by: 0.35)

    for key in ["muted", "purple", "string"] {
      #expect(theme.readable(try color(key), on: [tinted]).contrast(with: tinted) >= 4.5, "\(theme.name) \(key)")
    }
  }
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

@Test func theDefaultWorkflowVisorShipsReadsAndHasItsReviewStage() throws {
  let workflow = try #require(WorkflowDraft.shippedDefault)

  #expect(workflow.stages.count <= WorkflowDraft.stageLimit)
  #expect(workflow.stages.contains { $0.id == Ticket.reviewStage })
}

@Test func takesAnSSHHostOnlyAsTheDesktopsEditorSettingsDo() {
  #expect(EditorChoice.acceptsSSHHost("me@build-box.local"))
  #expect(EditorChoice.acceptsSSHHost("devbox"))
  #expect(!EditorChoice.acceptsSSHHost("devbox -oProxyCommand=touch"))
  #expect(!EditorChoice.acceptsSSHHost("devbox:2222"))
  #expect(!EditorChoice.acceptsSSHHost(String(repeating: "a", count: 254)))
}

@Test func localBackendErrorCodesAndPathsComeFromTheContract() {
  let rules = Contract.shared.localBackend

  #expect(LocalBackendErrorCode.allCases.map(\.rawValue) == rules.errorCodes)
  #expect(!rules.bun.isEmpty)
  #expect(!rules.cli.isEmpty)
  #expect(!rules.checkoutCli.isEmpty)
  #expect(!rules.resources.isEmpty)
  #expect(!rules.profile.isEmpty)
  #expect(!rules.logFile.isEmpty)
}
