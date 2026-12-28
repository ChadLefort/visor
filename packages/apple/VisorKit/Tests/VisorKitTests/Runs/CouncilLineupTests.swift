import Foundation
import Testing

@testable import VisorKit

private struct LineupCases: Decodable {
  struct Edit: Decodable, Sendable {
    let name: String
    let from: CouncilLineup
    let edit: String
    let part: String?
    let slot: CouncilSlot?
    let to: CouncilLineup

    func edited() throws -> CouncilLineup {
      var lineup = from
      let part = part.flatMap(CouncilLineup.Part.init)

      switch edit {
      case "add": lineup.add(try #require(part))
      case "remove": lineup.remove(try #require(part), try #require(slot).id)
      case "change": lineup.change(try #require(part), to: try #require(slot))
      case "addApply": lineup.addApply()
      case "changeApply": lineup.changeApply(to: try #require(slot))
      case "removeApply": lineup.removeApply()
      default: Issue.record("Unknown edit \(edit)")
      }

      return lineup
    }
  }

  struct Limit: Decodable, Sendable {
    let name: String
    let lineup: CouncilLineup
    let canAdd: [String: Bool]
    let copies: [String: Int]
    let start: String
  }

  struct Request: Decodable, Sendable {
    let request: String
    let blocked: Bool
  }

  let edits: [Edit]
  let limits: [Limit]
  let requests: [Request]
}

private let cases = Result {
  try sharedFixture("packages/shared/src/agents/council-lineup.fixtures.json", as: LineupCases.self)
}

@Test(arguments: try cases.get().edits)
private func aLineupChangesAsTheWebChangesIt(_ item: LineupCases.Edit) throws {
  let edited = try item.edited()

  #expect(edited == item.to, "\(item.name)")
}

@Test(arguments: try cases.get().limits)
private func rolesHoldAsManyCopiesAsTheServerRuns(_ item: LineupCases.Limit) {
  let parts = CouncilLineup.Part.allCases
  let copies = parts.flatMap { part in
    item.lineup[part].map { ($0.id, item.lineup.copiesLimit(part, $0.id)) }
  }

  #expect(parts.map(item.lineup.canAdd) == parts.map { item.canAdd[$0.rawValue] }, "\(item.name)")
  #expect(Dictionary(uniqueKeysWithValues: copies) == item.copies, "\(item.name)")
  #expect(item.lineup.startLabel == item.start, "\(item.name)")
}

@Test(arguments: try cases.get().requests)
private func aCouncilNeedsARequest(_ item: LineupCases.Request) throws {
  var edit = CouncilEdit(try proposal(lineup: try #require(try cases.get().edits.first).from))

  edit.request = item.request
  #expect((edit.problem != nil) == item.blocked, "\(item.request)")
}

@Test func aCouncilInAVmSaysWhatDiffers() throws {
  let lineup = try #require(try cases.get().edits.first).from
  let notes = #"[{"note":"Reviewer left out"},{"slot":"w1","note":"Gemini in its place"}]"#
  let noted = try proposal(lineup: lineup, more: #","notes":\#(notes)"#)

  #expect(noted.notes?.map(\.slot) == [nil, "w1"])
  #expect(noted.noteLines == ["Reviewer left out", "Worker 1: Gemini in its place"])
  #expect(try proposal(lineup: lineup).noteLines.isEmpty)
}

@Test func aReportSaysWhatAVmChangedOnlyWhereItsTextDoesNot() throws {
  let run = { (reviews: String) in
    try JSONDecoder().decode(
      CouncilRun.self,
      from: Data(
        #"{"id":"r","council":"c","mode":"review","phase":"done","members":[],"reviews":\#(reviews),"notes":["Left out."]}"#
          .utf8))
  }

  #expect(try run(#"[{"number":1,"text":"Fine."}]"#).reportNotes == ["Left out."])
  #expect(try run("[]").reportNotes.isEmpty)
}

@Test func aSavedCouncilReadsBackOverWhatWasTyped() throws {
  let proposed = CouncilEdit(try proposal(lineup: try #require(try cases.get().edits.first).from))
  var typed = proposed
  var draft = ProposalDraft<CouncilEdit>()

  typed.request = "Look twice. "
  draft.change(to: typed, over: proposed)
  draft.sends(typed, over: proposed)

  var saved = typed

  saved.request = "Look twice."
  #expect(draft.edit(over: saved) == typed)
}

private func proposal(lineup: CouncilLineup, more: String = "") throws -> CouncilProposal {
  let lineup = String(decoding: try JSONEncoder().encode(lineup), as: UTF8.self)

  return try JSONDecoder().decode(
    CouncilProposal.self,
    from: Data(
      #"{"id":"p1","council":"co-review","path":"/c.md","request":"Look","lineup":\#(lineup),"problems":[]\#(more)}"#
        .utf8))
}
