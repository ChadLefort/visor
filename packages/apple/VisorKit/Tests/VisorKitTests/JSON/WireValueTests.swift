import Foundation
import Testing

@testable import VisorKit

@Test func unknownValuesFromANewerServerStillDecode() throws {
  func read<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(type, from: Data(json.utf8))
  }

  #expect(try read([MessageRole].self, #"["user","narrator"]"#) == [.user, .system])
  #expect(try read([TicketStatus].self, #"["waiting","paused"]"#) == [.waiting, .other("paused")])
  #expect(try read(TicketKind.self, #""meeting""#) == .general)
  #expect(try read(WorkflowMode.self, #""hybrid""#) == .manual)
  #expect(try read(ThinkingLevel.self, #""ultra""#) == .other("ultra"))
  #expect(try read(GithubCheckState.self, #""stale""#) == .neutral)
  #expect(try read(PullState.self, #""draft""#) == .open)
  #expect(try read(PullReview.self, #""commented""#) == .none)
  #expect(try read([ErrorReportsStatus.State].self, #"["paused"]"#) == [.unknown("paused")])
  #expect(try read([McpServer.Status].self, #"["restarting"]"#) == [.unknown])
  #expect(try read([SkillCheck.Status].self, #"["shared"]"#) == [.unknown])
  #expect(try read([ServerStatus].self, #"["rebooting"]"#) == [.pending])
  #expect(try read([ContainerHealth].self, #"["degraded"]"#) == [.none])
  #expect(try read([TerminalChatInterrupt].self, #"["ctrl-d"]"#) == [.escape])
  #expect(try read([TerminalChatState].self, #"["booting"]"#) == [.unsupported])
  #expect(try read([TerminalChatAgentState].self, #"["paused"]"#) == [.done])
  #expect(try read([TerminalChatQuestionSubmitMode].self, #"["tui-wizard"]"#) == [.tuiMenu])
  #expect(try read([ReviewerState].self, #"["dismissed"]"#) == [.commented])
  #expect(try read([GithubMergeStatus].self, #"["has-hooks"]"#) == [.unknown])
  #expect(try read([GithubMergeOutcome].self, #"["queued"]"#) == [.merged])
  #expect(try read([MemorySummary.Kind].self, #"["team"]"#) == [.other])
  #expect(try read([MemoryEntry.Verdict].self, #"["stale"]"#) == [.other])
  #expect(try read([ActivityStatus].self, #"["paused"]"#) == [.other("paused")])
  #expect(try read([GitPill.Kind].self, #"["stash"]"#) == [.unknown("stash")])
  #expect(try read([GitSegment.Half].self, #"["middle"]"#) == [.unknown])
  #expect(try read([GitAction.Kind].self, #"["squash"]"#) == [.unknown("squash")])
  #expect(try read([GitActionResult.Refusal].self, #"["locked"]"#) == [.unknown("locked")])
  #expect(try read([RunState].self, #"["queued"]"#) == [.other("queued")])
  #expect(try read([ArtifactSummary.Kind].self, #"["pdf"]"#) == [.other])
  #expect(try read([CouncilRun.Phase].self, #"["vote"]"#) == [.other])
  #expect(try read([CouncilMember.Role].self, #"["judge"]"#) == [.other])
  #expect(try read([CouncilMember.State].self, #"["queued"]"#) == [.other])
  #expect(try read([RexStatus].self, #"["asleep"]"#) == [.idle])
  #expect(try read([LoginMethod].self, #"["passkey"]"#) == [.unknown("passkey")])
  #expect(try read([ModelLoginState.Status].self, #"["expired"]"#) == [.unknown("expired")])
  #expect(try read([LoginPrompt.Kind].self, #"["qr"]"#) == [.unknown("qr")])
  #expect(try read([ProviderUsage.ErrorCode].self, #"["RATE_LIMITED"]"#) == [.unknown("RATE_LIMITED")])
  #expect(try read([ProviderUsage.ErrorReason].self, #"["quota"]"#) == [.unknown("quota")])
  #expect(try read([InstructionsFile.State].self, #"["locked"]"#) == [.unknown])
  #expect(try read([Connection.State].self, #"["paused"]"#) == [.unknown])
  #expect(try read([BotMark.State].self, #"["snoozed"]"#) == [.unknown])
  #expect(try read([BotOverview.Kind].self, #"["workflow"]"#) == [.unknown])
  #expect(try read([VmState].self, #"["stopped","moving"]"#) == [.stopped, .step("moving")])
  #expect(VmState(rawValue: "moving")?.words == nil)
  #expect(try read([PairingSide.State].self, #"["paused"]"#) == [.failed])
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
