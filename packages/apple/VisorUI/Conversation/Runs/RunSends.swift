import VisorKit

extension ConversationModel {
  func moveTargets(for run: Run, answers: RunInstances?, in app: AppModel) -> [RunTarget] {
    runPlaces(in: app).filter { $0.url != run.instance?.url }.map { member in
      RunTarget(member, answer: answers?.instances.first { $0.url == member.url })
    }
  }

  func submit(_ submission: Submission, _ action: @escaping @MainActor (VisorClient, String) async throws -> Void) {
    guard let client else { return }

    let key = key

    submission.run { try await action(client, key) }
  }
}
