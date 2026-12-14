import Foundation
import VisorKit

enum GhostSamples {
  private static let at = "2026-01-01T09:00:00.000Z"

  private static let summaries = [
    "Tidy the release notes before the build goes out",
    "Why does the sign-in page hang on a slow network",
    "Plan the week",
    "Move the backups to the new disk and check them",
    "Answer the question about the calendar sync",
    "Rename the settings sections",
    "Draft the onboarding email",
    "Look into the flaky test on the merge queue",
  ]

  static func line(_ index: Int) -> String { summaries[index % summaries.count] }

  static let sites: [Site] = ["Bookshop", "Shop on the phone", "Chamber board"].enumerated().map { index, title in
    Site(
      id: "ghost-\(index)", title: title, address: URL(string: "http://localhost"),
      localUrl: "http://localhost:\(5173 + index)/", running: true)
  }

  static let tickets: [Ticket] = decode(
    summaries.enumerated().map { index, summary in
      let kind = index.isMultiple(of: 3) ? "coding" : "chat"

      return
        #"{"key":"GHOST-\#(index + 100)","source":"local","kind":"\#(kind)","summary":"\#(summary)","description":"","mode":"manual","status":"waiting","stage":"build","stages":[],"createdAt":"\#(at)","updatedAt":"\#(at)","results":[]}"#
    })

  static let todos: [OwnerTodo] = decode(
    ["Book the dentist", "Send the invoice for October", "Water the plants", "Renew the passport"].enumerated()
      .map { index, title in
        let due = index.isMultiple(of: 2) ? #""dueAt":"\#(at)","# : ""

        return
          #"{"id":"ghost-\#(index)","title":"\#(title)","notes":"",\#(due)"revision":1,"createdAt":"\#(at)","updatedAt":"\#(at)"}"#
      })

  static let needs: [NeedRow] = decode(
    summaries.prefix(4).enumerated().map { index, title in
      #"{"id":"ghost-\#(index)","kind":"approval","title":"\#(title)","detail":"Waiting on you since this morning","actions":[]}"#
    })

  static let pulls: [GithubPull] = decode(
    summaries.prefix(5).enumerated().map { index, title in
      #"{"repository":"visor/app","number":\#(index + 100),"title":"\#(title)","url":"","author":"someone","draft":false,"state":"open","branch":"ghost-branch-\#(index)","base":"main","additions":1,"deletions":1,"review":"none","mergeable":"mergeable","checks":"passed","labels":[],"updatedAt":"\#(at)","stage":"review","statusLabel":"Open"}"#
    })

  static let runs: [GithubRun] = decode(
    summaries.prefix(5).enumerated().map { index, title in
      #"{"repository":"visor/app","id":\#(index),"title":"\#(title)","workflow":"Checks","branch":"ghost-branch-\#(index)","event":"push","state":"passed","url":"","createdAt":"\#(at)"}"#
    })

  static let systems: [ServersOverview.System] = decode(
    ["web-1", "backups", "media-server"].map { name in
      #"{"id":"\#(name)","name":"\#(name)","status":"up","os":"Ubuntu 24.04","uptime":864000,"cpu":12,"memoryPercent":40,"memory":{"used":6871947674,"total":17179869184},"diskPercent":60,"disk":{"used":150323855360,"total":250539758933},"network":{"recv":1048576,"sent":262144},"containers":8,"spark":[[0,30],[1,45],[2,35],[3,55],[4,40]]}"#
    })

  static let events: [Occurrence] = {
    let events = ["Team standup", "Dentist"].enumerated().map { index, title in
      #"{"id":"ghost-\#(index)","title":"\#(title)","body":"","location":"Office","time":{"kind":"timed","start":"\#(at)","end":"\#(at)"},"revision":1}"#
    }
    let json = #"{"events":[\#(events.joined(separator: ","))],"home":[]}"#

    return decode(json, as: CalendarSources.self).map { Occurrence.all($0) } ?? []
  }()

  private static func decode<Value: Decodable>(_ items: [String]) -> [Value] {
    decode("[\(items.joined(separator: ","))]", as: [Value].self) ?? []
  }

  // A model that no longer reads its sample would quietly leave its screen with no ghost, so a debug
  // build, like the tours run, stops on it.
  private static func decode<Value: Decodable>(_ json: String, as type: Value.Type) -> Value? {
    do {
      return try JSONDecoder().decode(type, from: Data(json.utf8))
    } catch {
      assertionFailure("A ghost sample no longer decodes as \(type): \(error)")

      return nil
    }
  }
}
