import SwiftUI
import VisorKit

@MainActor @Observable
final class SplitPlaces {
  struct Readiness: Equatable {
    let text: String
    let holds: Bool
    let blocked: Bool
  }

  private var answers: [String: RunInstances] = [:]
  private var asked: Set<String> = []

  func ask(about projects: Set<String>, in model: ConversationModel) async {
    guard let client = model.client else { return }

    for project in projects {
      answers[project] = (try? await client.runInstances(project: project)) ?? answers[project]
      asked.insert(project)
    }
  }

  func answer(_ instance: String, on project: String?) -> RunInstances.Instance? {
    project.flatMap { answers[$0] }?.instances.first { $0.url == instance }
  }

  func readiness(of line: SplitLine, on project: String?, among members: [LinkMember]) -> Readiness? {
    guard let instance = line.instance, let project else { return nil }

    let name = members.first { $0.url == instance }?.name ?? URL(string: instance)?.host() ?? instance

    guard asked.contains(project) else { return Readiness(text: "Checking \(name)", holds: true, blocked: false) }

    return answer(instance, on: project)?.start.map {
      Readiness(text: $0.text, holds: $0.blocked, blocked: $0.blocked)
    }
  }
}

extension ConversationModel {
  func runPlaces(in app: AppModel) -> [LinkMember] {
    let link = instance == nil ? app.group.link : link

    return link?.mentioned(inVm: ticket?.workingVm) ?? []
  }

  func offersMove(_ run: Run, in app: AppModel) -> Bool {
    run.active && ticket?.worksInVm != true && !runPlaces(in: app).isEmpty
  }

  func runHere(in app: AppModel) -> String {
    instance?.url ?? app.group.link?.selfURL ?? RunTarget.here
  }
}
