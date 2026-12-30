import SwiftUI
import VisorKit

struct SplitLineEditing {
  let line: SplitLine
  let home: String?
  let chat: Bool
  let projects: [Project]
  let workflows: RunWorkflows?
  let change: (SplitLine) -> Void

  var projectName: String {
    guard let path = line.project ?? home else { return "This directory" }

    return projects.first { $0.path == path }?.name
      ?? line.project.map { URL(fileURLWithPath: $0).lastPathComponent } ?? "This directory"
  }

  var workflowName: String {
    switch line.runsAs {
    case .auto: "Project's workflow"
    case .chat: "Chat"
    case .workflow(let id): workflows?.name(of: id) ?? id
    }
  }

  var projectPicker: some View {
    Picker("Project", selection: moving(\.project)) {
      if !projects.contains(where: { $0.path == home }) { Text("This directory").tag(String?.none) }
      ForEach(projects) { Text($0.name).tag($0.path == home ? nil : Optional($0.path)) }
    }
  }

  var workflowPicker: some View {
    Picker("Workflow", selection: moving(\.runsAs)) {
      Text("Project's workflow").tag(RunsAs.auto)
      Text("Chat").tag(RunsAs.chat)
      ForEach(workflows?.choices ?? []) { Text($0.name).tag(RunsAs.workflow($0.id)) }
    }
  }

  @ViewBuilder
  func instanceToggles(_ members: [LinkMember], places: SplitPlaces) -> some View {
    Toggle("This instance", isOn: runs(on: nil))

    ForEach(members) { member in
      let answer = RunTarget(member, answer: places.answer(member.url, on: line.project ?? home))

      Toggle(isOn: runs(on: member.url)) {
        Text(member.name)
        Text(answer.status)
      }
      .disabled(!answer.pickable)
    }
  }

  func set<Value>(_ field: WritableKeyPath<SplitLine, Value>, _ value: Value) {
    var next = line

    next[keyPath: field] = value
    change(next)
  }

  private func runs(on instance: String?) -> Binding<Bool> {
    let place = moving(\.instance)

    return Binding(get: { place.wrappedValue == instance }, set: { _ in place.wrappedValue = instance })
  }

  private func moving<Value>(_ field: WritableKeyPath<SplitLine, Value>) -> Binding<Value> {
    Binding(
      get: { line[keyPath: field] },
      set: { value in
        var next = line

        next[keyPath: field] = value
        if chat { next.stopsAfter = nil }
        change(next)
      })
  }
}
