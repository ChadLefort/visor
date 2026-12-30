import Foundation
import Testing

@testable import VisorKit

@Test func unknownValuesFromANewerServerStillDecode() throws {
  #expect(try decoded(#"["user","narrator"]"#, as: [MessageRole].self) == [.user, .system])
  #expect(try decoded(#"["waiting","paused"]"#, as: [TicketStatus].self) == [.waiting, .other("paused")])
  #expect(try decoded(#""meeting""#, as: TicketKind.self) == .general)
  #expect(try decoded(#""hybrid""#, as: WorkflowMode.self) == .manual)
  #expect(try decoded(#""ultra""#, as: ThinkingLevel.self) == .other("ultra"))
  #expect(try decoded(#""stale""#, as: GithubCheckState.self) == .neutral)
  #expect(try decoded(#""draft""#, as: PullState.self) == .open)
  #expect(try decoded(#""commented""#, as: PullReview.self) == .none)
  #expect(try decoded(#"["paused"]"#, as: [ErrorReportsStatus.State].self) == [.unknown])
  #expect(try decoded(#"["restarting"]"#, as: [McpServer.Status].self) == [.unknown])
  #expect(try decoded(#"["shared"]"#, as: [SkillCheck.Status].self) == [.unknown])
  #expect(try decoded(#"["rebooting"]"#, as: [ServerStatus].self) == [.pending])
  #expect(try decoded(#"["degraded"]"#, as: [ContainerHealth].self) == [.none])
  #expect(try decoded(#"["ctrl-d"]"#, as: [TerminalChatInterrupt].self) == [.escape])
  #expect(try decoded(#"["booting"]"#, as: [TerminalChatState].self) == [.unsupported])
  #expect(try decoded(#"["paused"]"#, as: [TerminalChatAgentState].self) == [.done])
  #expect(try decoded(#"["tui-wizard"]"#, as: [TerminalChatQuestionSubmitMode].self) == [.tuiMenu])
  #expect(try decoded(#"["dismissed"]"#, as: [ReviewerState].self) == [.commented])
  #expect(try decoded(#"["has-hooks"]"#, as: [GithubMergeStatus].self) == [.unknown])
  #expect(try decoded(#"["queued"]"#, as: [GithubMergeOutcome].self) == [.merged])
  #expect(try decoded(#"["team"]"#, as: [MemorySummary.Kind].self) == [.other])
  #expect(try decoded(#"["stale"]"#, as: [MemoryEntry.Verdict].self) == [.other])
  #expect(try decoded(#"["paused"]"#, as: [ActivityStatus].self) == [.other("paused")])
  #expect(try decoded(#"["stash"]"#, as: [GitPill.Kind].self) == [.unknown])
  #expect(try decoded(#"["middle"]"#, as: [GitSegment.Half].self) == [.unknown])
  #expect(try decoded(#"["squash"]"#, as: [GitAction.Kind].self) == [.unknown("squash")])
  #expect(try decoded(#"["locked"]"#, as: [GitActionResult.Refusal].self) == [.unknown])
  #expect(try decoded(#"["queued"]"#, as: [RunState].self) == [.other("queued")])
  #expect(try decoded(#"["pdf"]"#, as: [ArtifactSummary.Kind].self) == [.other])
  #expect(try decoded(#"["vote"]"#, as: [CouncilRun.Phase].self) == [.other])
  #expect(try decoded(#"["judge"]"#, as: [CouncilMember.Role].self) == [.other])
  #expect(try decoded(#"["queued"]"#, as: [CouncilMember.State].self) == [.other])
  #expect(try decoded(#"["asleep"]"#, as: [RexStatus].self) == [.idle])
  #expect(try decoded(#"["passkey"]"#, as: [LoginMethod].self) == [.unknown])
  #expect(try decoded(#"["expired"]"#, as: [ModelLoginState.Status].self) == [.unknown])
  #expect(try decoded(#"["qr"]"#, as: [LoginPrompt.Kind].self) == [.unknown])
  #expect(try decoded(#"["RATE_LIMITED"]"#, as: [ProviderUsage.ErrorCode].self) == [.unknown])
  #expect(try decoded(#"["quota"]"#, as: [ProviderUsage.ErrorReason].self) == [.unknown])
  #expect(try decoded(#"["locked"]"#, as: [InstructionsFile.State].self) == [.unknown])
  #expect(try decoded(#"["paused"]"#, as: [Connection.State].self) == [.unknown])
  #expect(try decoded(#"["snoozed"]"#, as: [BotMark.State].self) == [.unknown])
  #expect(try decoded(#"["workflow"]"#, as: [BotOverview.Kind].self) == [.unknown])
  #expect(try decoded(#"["stopped","moving"]"#, as: [VmState].self) == [.stopped, .step("moving")])
  #expect(VmState(rawValue: "moving")?.words == nil)
  #expect(try decoded(#"["paused"]"#, as: [PairingSide.State].self) == [.failed])
}

@Test func aThinkingLevelFromANewerServerGoesBackUnchanged() throws {
  #expect(String(decoding: try JSONEncoder().encode(ThinkingLevel.other("ultra")), as: UTF8.self) == #""ultra""#)
}

@Test func writesInstantsAsTheServerTakesThem() throws {
  let instant = try #require(ISO8601.date("2026-11-21T07:00:00Z"))

  #expect(ISO8601.string(instant) == "2026-11-21T07:00:00.000Z")
}

@Test func readsInstantsInEachShapeTheServerAndJiraWrite() {
  let instant = ISO8601.date("2026-11-21T07:00:00Z")

  #expect(instant != nil)

  for text in [
    "2026-11-21T07:00:00.000Z", "2026-11-21T08:00:00.000+01:00", "2026-11-21T01:00:00.000-0600", "2026-11-21T07:00:00",
  ] {
    #expect(ISO8601.date(text) == instant, "\(text)")
  }
}
