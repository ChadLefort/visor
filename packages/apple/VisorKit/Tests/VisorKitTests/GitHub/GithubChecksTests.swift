import Testing

@testable import VisorKit

private struct ByWorkflowCase: Decodable {
  struct Group: Decodable, Equatable {
    let workflow: String
    let checks: [String]
  }

  let name: String
  let checks: [GithubCheck]
  let groups: [Group]
}

@Test(
  arguments: try sharedFixture("packages/shared/src/ci/checks-by-workflow.fixtures.json", as: [ByWorkflowCase].self))
private func groupsChecksByWorkflowLikeTypeScript(_ item: ByWorkflowCase) {
  let groups = GithubCheck.byWorkflow(item.checks).map {
    ByWorkflowCase.Group(workflow: $0.workflow, checks: $0.checks.map(\.name))
  }

  #expect(groups == item.groups, "\(item.name)")
}
